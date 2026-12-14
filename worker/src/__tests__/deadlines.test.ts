import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../index';
import { syncAllDueRounds, syncRoundDeadline } from '../lib/deadlines';
import type { Env, LeagueRow, RoundRow } from '../types';
import { createSqliteD1 } from './sqliteD1';

describe('Music League pacing modes & schedule management', () => {
  let app: ReturnType<typeof createApp>;
  let env: Env;

  beforeEach(() => {
    app = createApp();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };
  });

  async function api(path: string, init: RequestInit = {}, token?: string) {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const req = new Request(`http://127.0.0.1:8787${path}`, { ...init, headers });
    const res = await app.fetch(req, env);
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  async function registerTwoPlayers() {
    const u1 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'alice', displayName: 'Alice', password: 'password1' }),
    });
    const u2 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'bob', displayName: 'Bob', password: 'password2' }),
    });
    return {
      token1: u1.json.token as string,
      token2: u2.json.token as string,
    };
  }

  it('Steady mode never advances early and opens next round after break expires', async () => {
    const { token1, token2 } = await registerTwoPlayers();

    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Steady Friday Club',
          deadlineMode: 'steady',
          submissionDurationHours: 48,
          votingDurationHours: 72,
          breakBetweenRoundsHours: 12,
          pointsPerRound: 5,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          rounds: [
            { prompt: 'Round 1 Theme' },
            { prompt: 'Round 2 Theme' },
          ],
        }),
      },
      token1
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string };

    await api('/api/leagues/join', { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) }, token2);

    const detail = await api(`/api/leagues/${league.id}`, {}, token1);
    const rounds = detail.json.rounds as Array<{ id: string; roundNumber: number; status: string; opensAt: string; submissionDeadline: string; votingDeadline: string }>;
    const r1 = rounds.find((r) => r.roundNumber === 1)!;
    const r2 = rounds.find((r) => r.roundNumber === 2)!;
    expect(r1.status).toBe('SUBMITTING');
    expect(r2.status).toBe('DRAFT');
    // Round 2 opens 12h after Round 1 voting deadline
    expect(Date.parse(r2.opensAt) - Date.parse(r1.votingDeadline)).toBe(12 * 3_600_000);

    // Both submit -> Steady stays in SUBMITTING
    await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '1SteadyTrack0000000001',
          trackName: 'Steady One',
          artistNames: 'Artist 1',
        }),
      },
      token1
    );
    const sub2 = await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '2SteadyTrack0000000002',
          trackName: 'Steady Two',
          artistNames: 'Artist 2',
        }),
      },
      token2
    );
    expect(sub2.status).toBe(200);
    expect(sub2.json.autoAdvancedTo).toBeNull();

    // Advance strictly when submission_deadline expires
    const leagueRow = (await env.DB.prepare('SELECT * FROM leagues WHERE id = ?').bind(league.id).first<LeagueRow>())!;
    await env.DB.prepare('UPDATE rounds SET submission_deadline = ?, voting_deadline = ? WHERE id = ?')
      .bind('2020-01-01T00:00:00.000Z', '2020-01-04T00:00:00.000Z', r1.id)
      .run();
    const expiredSubRound = (await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(r1.id).first<RoundRow>())!;
    const afterSubSync = await syncRoundDeadline(env.DB, expiredSubRound, leagueRow, new Date('2020-01-02T00:00:00.000Z'));
    expect(afterSubSync.status).toBe('VOTING');
    expect(afterSubSync.voting_deadline).toBe('2020-01-04T00:00:00.000Z');

    // Voting expiry marks R1 as RESULTS, keeps R2 DRAFT during 12h break, then opens R2 after break
    await env.DB.prepare('UPDATE rounds SET opens_at = ? WHERE id = ?')
      .bind('2020-01-04T12:00:00.000Z', r2.id)
      .run();

    const syncedAtClose = await syncAllDueRounds(env.DB, new Date('2020-01-04T01:00:00.000Z'));
    expect(syncedAtClose).toBe(1);
    const r1Closed = await env.DB.prepare('SELECT status FROM rounds WHERE id = ?').bind(r1.id).first<{ status: string }>();
    const r2DuringBreak = await env.DB.prepare('SELECT status FROM rounds WHERE id = ?').bind(r2.id).first<{ status: string }>();
    expect(r1Closed?.status).toBe('RESULTS');
    expect(r2DuringBreak?.status).toBe('DRAFT');

    const syncedAfterBreak = await syncAllDueRounds(env.DB, new Date('2020-01-04T13:00:00.000Z'));
    expect(syncedAfterBreak).toBe(1);
    const r2AfterBreak = await env.DB.prepare('SELECT status FROM rounds WHERE id = ?').bind(r2.id).first<{ status: string }>();
    expect(r2AfterBreak?.status).toBe('SUBMITTING');
  });

  it('Accelerated mode releases voting and results early without moving fixed deadlines or Round 2 opening', async () => {
    const { token1, token2 } = await registerTwoPlayers();

    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Accelerated Club',
          deadlineMode: 'accelerated',
          submissionDurationHours: 72,
          votingDurationHours: 96,
          breakBetweenRoundsHours: 0,
          pointsPerRound: 5,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          rounds: [
            { prompt: 'Accel Round 1' },
            { prompt: 'Accel Round 2' },
          ],
        }),
      },
      token1
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string; deadlines: { mode: string } };
    expect(league.deadlines.mode).toBe('accelerated');

    await api('/api/leagues/join', { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) }, token2);

    const detail = await api(`/api/leagues/${league.id}`, {}, token1);
    const rounds = detail.json.rounds as Array<{ id: string; roundNumber: number; votingDeadline: string; opensAt: string }>;
    const r1 = rounds.find((r) => r.roundNumber === 1)!;
    const r2 = rounds.find((r) => r.roundNumber === 2)!;
    const originalVotingDeadline = r1.votingDeadline;
    const originalR2OpensAt = r2.opensAt;

    await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '1AccelTrack00000000001',
          trackName: 'Accel One',
          artistNames: 'Artist A',
        }),
      },
      token1
    );
    const sub2 = await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '2AccelTrack00000000002',
          trackName: 'Accel Two',
          artistNames: 'Artist B',
        }),
      },
      token2
    );
    expect(sub2.json.autoAdvancedTo).toBe('VOTING');

    // Original votingDeadline is preserved under Accelerated!
    const view1 = await api(`/api/rounds/${r1.id}`, {}, token1);
    const r1Voting = view1.json.round as { status: string; votingDeadline: string };
    expect(r1Voting.status).toBe('VOTING');
    expect(r1Voting.votingDeadline).toBe(originalVotingDeadline);

    const view2 = await api(`/api/rounds/${r1.id}`, {}, token2);
    const p1Others = (view1.json.ballotTracks as Array<{ id: string; isOwnSubmission: boolean }>).filter((t) => !t.isOwnSubmission);
    const p2Others = (view2.json.ballotTracks as Array<{ id: string; isOwnSubmission: boolean }>).filter((t) => !t.isOwnSubmission);

    await api(
      `/api/rounds/${r1.id}/votes`,
      { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: p1Others[0].id, points: 5 }] }) },
      token1
    );
    const vote2 = await api(
      `/api/rounds/${r1.id}/votes`,
      { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: p2Others[0].id, points: 5 }] }) },
      token2
    );
    expect(vote2.json.autoAdvancedTo).toBe('RESULTS');
    expect(vote2.json.nextRoundOpenedId).toBeNull();

    // Round 2 stays DRAFT and preserves original opensAt schedule under Accelerated!
    const r2Row = await env.DB.prepare('SELECT status, opens_at FROM rounds WHERE id = ?')
      .bind(r2.id)
      .first<{ status: string; opens_at: string }>();
    expect(r2Row?.status).toBe('DRAFT');
    expect(r2Row?.opens_at).toBe(originalR2OpensAt);
  });

  it('Speedy mode shifts deadlines earlier and immediately opens Round 2 when voting finishes', async () => {
    const { token1, token2 } = await registerTwoPlayers();

    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Speedy Turnaround',
          deadlineMode: 'speedy',
          submissionDurationHours: 72,
          votingDurationHours: 48,
          breakBetweenRoundsHours: 0,
          pointsPerRound: 5,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          rounds: [
            { prompt: 'Speedy Round 1' },
            { prompt: 'Speedy Round 2' },
          ],
        }),
      },
      token1
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string };

    await api('/api/leagues/join', { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) }, token2);

    const detail = await api(`/api/leagues/${league.id}`, {}, token1);
    const rounds = detail.json.rounds as Array<{ id: string; roundNumber: number; votingDeadline: string }>;
    const r1 = rounds.find((r) => r.roundNumber === 1)!;
    const r2 = rounds.find((r) => r.roundNumber === 2)!;
    const originalVotingDeadlineMs = Date.parse(r1.votingDeadline);

    await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '1SpeedyTrack0000000001',
          trackName: 'Speedy One',
          artistNames: 'Artist 1',
        }),
      },
      token1
    );
    const sub2 = await api(
      `/api/rounds/${r1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '2SpeedyTrack0000000002',
          trackName: 'Speedy Two',
          artistNames: 'Artist 2',
        }),
      },
      token2
    );
    expect(sub2.json.autoAdvancedTo).toBe('VOTING');

    // Voting deadline moved earlier under Speedy (~48h from now instead of 72+48=120h from now)
    const view1 = await api(`/api/rounds/${r1.id}`, {}, token1);
    const shiftedVotingDeadlineMs = Date.parse((view1.json.round as { votingDeadline: string }).votingDeadline);
    expect(originalVotingDeadlineMs - shiftedVotingDeadlineMs).toBeGreaterThan(60 * 3_600_000);

    const view2 = await api(`/api/rounds/${r1.id}`, {}, token2);
    const p1Others = (view1.json.ballotTracks as Array<{ id: string; isOwnSubmission: boolean }>).filter((t) => !t.isOwnSubmission);
    const p2Others = (view2.json.ballotTracks as Array<{ id: string; isOwnSubmission: boolean }>).filter((t) => !t.isOwnSubmission);

    await api(
      `/api/rounds/${r1.id}/votes`,
      { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: p1Others[0].id, points: 5 }] }) },
      token1
    );
    const vote2 = await api(
      `/api/rounds/${r1.id}/votes`,
      { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: p2Others[0].id, points: 5 }] }) },
      token2
    );
    expect(vote2.json.autoAdvancedTo).toBe('RESULTS');
    expect(vote2.json.nextRoundOpenedId).toBe(r2.id);

    const r2Row = await env.DB.prepare('SELECT status FROM rounds WHERE id = ?')
      .bind(r2.id)
      .first<{ status: string }>();
    expect(r2Row?.status).toBe('SUBMITTING');
  });

  it('supports future kickoff, post-launch scheduleApplyScope, and rejects blank round themes', async () => {
    const { token1 } = await registerTwoPlayers();

    const blankThemeRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({ name: 'Blank Theme Test', rounds: [{ prompt: '   ' }] }),
      },
      token1
    );
    expect(blankThemeRes.status).toBe(400);

    const futureKickoff = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Scheduled Kickoff Club',
          deadlineMode: 'steady',
          submissionDurationHours: 48,
          votingDurationHours: 48,
          breakBetweenRoundsHours: 0,
          firstRoundStartsAt: futureKickoff,
          rounds: [
            { prompt: 'Custom Round One', description: 'Starts tomorrow' },
            { prompt: 'Custom Round Two', description: 'Queued next' },
          ],
        }),
      },
      token1
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string };

    const detail = await api(`/api/leagues/${league.id}`, {}, token1);
    const rounds = detail.json.rounds as Array<{
      id: string;
      roundNumber: number;
      status: string;
      opensAt: string;
      submissionDeadline: string;
    }>;
    const r1 = rounds.find((r) => r.roundNumber === 1)!;
    const r2 = rounds.find((r) => r.roundNumber === 2)!;
    expect(r1.status).toBe('DRAFT');
    expect(r1.opensAt).toBe(futureKickoff);
    expect(r2.status).toBe('DRAFT');

    // Sync after kickoff time opens Round 1 -> SUBMITTING while Round 2 remains DRAFT
    const leagueRow = (await env.DB.prepare('SELECT * FROM leagues WHERE id = ?').bind(league.id).first<LeagueRow>())!;
    const openedR1 = await syncRoundDeadline(
      env.DB,
      (await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(r1.id).first<RoundRow>())!,
      leagueRow,
      new Date(Date.parse(futureKickoff) + 60_000)
    );
    expect(openedR1.status).toBe('SUBMITTING');

    const beforeUpdate = await api(`/api/leagues/${league.id}`, {}, token1);
    const beforeR1 = (beforeUpdate.json.rounds as Array<{ roundNumber: number; submissionDeadline: string; votingDeadline: string }>).find(
      (r) => r.roundNumber === 1
    )!;

    // 1. scheduleApplyScope = 'upcoming' preserves Round 1 deadlines and shifts Round 2
    await api(
      `/api/leagues/${league.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          submissionDurationHours: 72,
          votingDurationHours: 72,
          breakBetweenRoundsHours: 24,
          scheduleApplyScope: 'upcoming',
        }),
      },
      token1
    );
    const afterUpcoming = await api(`/api/leagues/${league.id}`, {}, token1);
    const upR1 = (afterUpcoming.json.rounds as Array<{ roundNumber: number; submissionDeadline: string }>).find((r) => r.roundNumber === 1)!;
    const upR2 = (afterUpcoming.json.rounds as Array<{ roundNumber: number; opensAt: string; submissionDeadline: string }>).find((r) => r.roundNumber === 2)!;
    expect(upR1.submissionDeadline).toBe(beforeR1.submissionDeadline);
    expect(Date.parse(upR2.opensAt) - Date.parse(beforeR1.votingDeadline)).toBe(24 * 3_600_000);
    expect(Date.parse(upR2.submissionDeadline) - Date.parse(upR2.opensAt)).toBe(72 * 3_600_000);

    // 2. scheduleApplyScope = 'all' updates Round 1 AND cascades Round 2
    await api(
      `/api/leagues/${league.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          submissionDurationHours: 96,
          votingDurationHours: 48,
          breakBetweenRoundsHours: 0,
          scheduleApplyScope: 'all',
        }),
      },
      token1
    );
    const afterAll = await api(`/api/leagues/${league.id}`, {}, token1);
    const allR1 = (afterAll.json.rounds as Array<{ roundNumber: number; opensAt: string; submissionDeadline: string; votingDeadline: string }>).find(
      (r) => r.roundNumber === 1
    )!;
    const allR2 = (afterAll.json.rounds as Array<{ roundNumber: number; opensAt: string }>).find((r) => r.roundNumber === 2)!;
    expect(Date.parse(allR1.submissionDeadline) - Date.parse(allR1.opensAt)).toBe(96 * 3_600_000);
    expect(allR2.opensAt).toBe(allR1.votingDeadline);
  });
});
