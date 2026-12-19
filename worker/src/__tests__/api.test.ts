import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../index';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

export { createSqliteD1 };

describe('JamClan API end-to-end flow', () => {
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

  it('runs a complete league lifecycle while enforcing anonymity and vote rules', async () => {
    // 1. Register 3 players
    const u1 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'maya', displayName: 'Maya Lin', password: 'secret1' }),
    });
    expect(u1.status).toBe(201);
    const token1 = u1.json.token as string;

    const u2 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'leo', displayName: 'Leo Vance', password: 'secret2' }),
    });
    const token2 = u2.json.token as string;

    const u3 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'sam', displayName: 'Samira K', password: 'secret3' }),
    });
    const token3 = u3.json.token as string;

    // 2. Host creates a league with Round 1 included
    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Night Owl Vinyl',
          description: 'Track showdown',
          songsPerRound: 1,
          pointsPerRound: 10,
          maxPointsPerSong: 5,
          downvotesPerRound: 1,
          deadlineMode: 'steady',
          rounds: [
            {
              prompt: 'Songs for 2 AM rain',
              description: 'Moody synths or acoustic gems',
            },
          ],
        }),
      },
      token1
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string };

    // 3. Friends join via invite code
    const j2 = await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      token2
    );
    expect(j2.status).toBe(200);
    await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      token3
    );

    // 4. Fetch Round 1 created at league creation & verify new rounds cannot be added post-creation
    const initialDetail = await api(`/api/leagues/${league.id}`, {}, token1);
    const initialRounds = initialDetail.json.rounds as Array<{ id: string; roundNumber: number }>;
    expect(initialRounds).toHaveLength(1);
    const round = initialRounds[0];

    const addRoundRes = await api(
      `/api/leagues/${league.id}/rounds`,
      {
        method: 'POST',
        body: JSON.stringify({
          prompt: 'Bonus late round',
        }),
      },
      token1
    );
    expect(addRoundRes.status).toBe(403);
    expect(String(addRoundRes.json.error)).toMatch(/cannot be added/i);

    // 5. Submit tracks (Maya shows comment during voting, Leo hides comment until voting ends)
    const sub1 = await api(
      `/api/rounds/${round.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '4uLU6hMCjMI75M1A2tKUQC',
          trackName: 'Never Gonna Give You Up',
          artistNames: 'Rick Astley',
          note: 'Trust the process',
          hideNoteUntilResults: false,
        }),
      },
      token1
    );
    expect(sub1.status).toBe(200);

    // Duplicate track in same round should return 409
    const dupRes = await api(
      `/api/rounds/${round.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '4uLU6hMCjMI75M1A2tKUQC',
          trackName: 'Never Gonna Give You Up',
          artistNames: 'Rick Astley',
        }),
      },
      token2
    );
    expect(dupRes.status).toBe(409);

    const sub2 = await api(
      `/api/rounds/${round.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '7MXVkk9YMctZqd1Srtv4MB',
          trackName: 'Starboy',
          artistNames: 'The Weeknd',
          note: 'Secret reveal comment',
          hideNoteUntilResults: true,
        }),
      },
      token2
    );
    expect(sub2.status).toBe(200);

    const sub3 = await api(
      `/api/rounds/${round.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '0VjIjW4GlUZAMYd2vXMi3b',
          trackName: 'Blinding Lights',
          artistNames: 'The Weeknd',
        }),
      },
      token3
    );
    expect(sub3.status).toBe(200);

    // During SUBMITTING, user2 must NOT see user1's track, and sees own note + hide flag
    const submittingView = await api(`/api/rounds/${round.id}`, {}, token2);
    expect(submittingView.json.ballotTracks).toEqual([]);
    const mySubs2 = submittingView.json.mySubmissions as Array<{
      note: string;
      hideNoteUntilResults: boolean;
    }>;
    expect(mySubs2).toHaveLength(1);
    expect(mySubs2[0].note).toBe('Secret reveal comment');
    expect(mySubs2[0].hideNoteUntilResults).toBe(true);

    // 6. Host transitions to VOTING
    const toVoting = await api(
      `/api/rounds/${round.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'VOTING' }) },
      token1
    );
    expect(toVoting.status).toBe(200);

    // Verify VOTING hides submitter identity (`userId` / `user_id` absent) and hides deferred comments
    const voteView1 = await api(`/api/rounds/${round.id}`, {}, token1);
    const ballot = voteView1.json.ballotTracks as Array<Record<string, unknown>>;
    expect(ballot).toHaveLength(3);
    for (const track of ballot) {
      expect(track.userId).toBeUndefined();
      expect(track.user_id).toBeUndefined();
      expect(typeof track.isOwnSubmission).toBe('boolean');
    }
    expect(voteView1.json.effectivePointBudget).toBe(10);

    const mayaOnBallot = ballot.find((t) => t.trackName === 'Never Gonna Give You Up')!;
    const leoOnMayaBallot = ballot.find((t) => t.trackName === 'Starboy')!;
    // All comments stay hidden during voting; only the author sees a "hidden" marker.
    expect(mayaOnBallot.note).toBe('');
    expect(mayaOnBallot.noteHiddenUntilResults).toBe(true);
    expect(leoOnMayaBallot.note).toBe('');
    expect(leoOnMayaBallot.noteHiddenUntilResults).toBe(false);

    // Find own vs other tracks for token1
    const ownTrack = ballot.find((t) => t.isOwnSubmission === true)!;
    const otherTracks = ballot.filter((t) => t.isOwnSubmission === false);

    // Voting for own track must fail
    const selfVote = await api(
      `/api/rounds/${round.id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: ownTrack.id, points: 5 },
            { submissionId: otherTracks[0].id, points: 5 },
          ],
        }),
      },
      token1
    );
    expect(selfVote.status).toBe(400);

    // Valid votes from all 3 users
    const vote1 = await api(
      `/api/rounds/${round.id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: otherTracks[0].id, points: 5, comment: 'Top tier' },
            { submissionId: otherTracks[1].id, points: 5 },
          ],
        }),
      },
      token1
    );
    expect(vote1.status).toBe(200);

    // After Maya votes, liveResults still hides every comment until final results
    const liveView1 = await api(`/api/rounds/${round.id}`, {}, token1);
    const live1 = liveView1.json.liveResults as Array<{
      trackName: string;
      note: string;
      noteHiddenUntilResults: boolean;
    }>;
    expect(live1.find((r) => r.trackName === 'Never Gonna Give You Up')?.note).toBe('');
    expect(
      live1.find((r) => r.trackName === 'Never Gonna Give You Up')?.noteHiddenUntilResults
    ).toBe(true);
    expect(live1.find((r) => r.trackName === 'Starboy')?.note).toBe('');

    const voteView2 = await api(`/api/rounds/${round.id}`, {}, token2);
    const ballot2 = voteView2.json.ballotTracks as Array<Record<string, unknown>>;
    const leoOwnOnBallot = ballot2.find((t) => t.isOwnSubmission === true)!;
    expect(leoOwnOnBallot.note).toBe('');
    expect(leoOwnOnBallot.noteHiddenUntilResults).toBe(true);

    const others2 = ballot2.filter((t) => !t.isOwnSubmission);
    await api(
      `/api/rounds/${round.id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: others2[0].id, points: 5 },
            { submissionId: others2[1].id, points: 5 },
          ],
        }),
      },
      token2
    );

    // League views report per-round participation for the viewer and everyone else.
    type RoundSummary = {
      id: string;
      submittedCount: number;
      votedCount: number;
      userHasSubmitted: boolean;
      userHasVoted: boolean;
    };
    const midVoteDetail = await api(`/api/leagues/${league.id}`, {}, token3);
    const midVoteRound = (midVoteDetail.json.rounds as RoundSummary[]).find(
      (r) => r.id === round.id
    )!;
    expect(midVoteRound.submittedCount).toBe(3);
    expect(midVoteRound.votedCount).toBe(2);
    expect(midVoteRound.userHasSubmitted).toBe(true);
    expect(midVoteRound.userHasVoted).toBe(false);
    const midVoteList = await api('/api/leagues', {}, token1);
    const listed = (midVoteList.json.leagues as Array<{ activeRound: RoundSummary | null }>)[0];
    expect(listed.activeRound?.votedCount).toBe(2);
    expect(listed.activeRound?.userHasVoted).toBe(true);

    const voteView3 = await api(`/api/rounds/${round.id}`, {}, token3);
    const others3 = (voteView3.json.ballotTracks as Array<Record<string, unknown>>).filter(
      (t) => !t.isOwnSubmission
    );
    await api(
      `/api/rounds/${round.id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: others3[0].id, points: 5 },
            { submissionId: others3[1].id, points: 5 },
          ],
        }),
      },
      token3
    );

    // 7. Reveal RESULTS — both visible and deferred submission comments are revealed
    const toResults = await (async () => { await env.DB.prepare('UPDATE rounds SET voting_deadline = ? WHERE id = ?').bind('2020-01-01T00:00:00.000Z', round.id).run(); return api(`/api/rounds/${round.id}`, {}, token1); })();
    expect(toResults.status).toBe(200);

    const resultsView = await api(`/api/rounds/${round.id}`, {}, token1);
    const results = resultsView.json.results as Array<{
      trackName: string;
      note: string;
      totalPoints: number;
      submitterDisplayName: string;
    }>;
    expect(results).toHaveLength(3);
    expect(results[0].totalPoints).toBe(10);
    expect(results[0].submitterDisplayName).toBeTruthy();
    expect(results.find((r) => r.trackName === 'Never Gonna Give You Up')?.note).toBe(
      'Trust the process'
    );
    expect(results.find((r) => r.trackName === 'Starboy')?.note).toBe('Secret reveal comment');

    // Check league leaderboard updated
    const leagueDetail = await api(`/api/leagues/${league.id}`, {}, token1);
    const lb = leagueDetail.json.leaderboard as { standings: Array<{ totalPoints: number }> };
    expect(lb.standings.every((s) => s.totalPoints === 10)).toBe(true);
  });

  it('prevents anyone (including host) from opening future rounds until the current round completes', async () => {
    const u1 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'host1', displayName: 'Host One', password: 'secret1' }),
    });
    const hostToken = u1.json.token as string;

    const u2 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'player2', displayName: 'Player Two', password: 'secret2' }),
    });
    const memberToken = u2.json.token as string;

    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Sequential Rounds League',
          deadlineMode: 'steady',
          rounds: [
            { prompt: 'Round 1 Prompt' },
            { prompt: 'Round 2 Prompt' },
          ],
        }),
      },
      hostToken
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string };

    await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      memberToken
    );

    const detail = await api(`/api/leagues/${league.id}`, {}, hostToken);
    const roundsList = detail.json.rounds as Array<{ id: string; roundNumber: number; status: string }>;
    const round1 = roundsList.find((r) => r.roundNumber === 1)!;
    const round2 = roundsList.find((r) => r.roundNumber === 2)!;
    expect(round1.status).toBe('SUBMITTING');
    expect(round2.status).toBe('DRAFT');

    // Member cannot open Round 2
    const memberOpen = await api(
      `/api/rounds/${round2.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      memberToken
    );
    expect(memberOpen.status).toBe(403);

    // Host cannot open Round 2 while Round 1 is SUBMITTING
    const round2ViewSub = await api(`/api/rounds/${round2.id}`, {}, hostToken);
    expect(round2ViewSub.json.blockingRound).toEqual({
      id: round1.id,
      roundNumber: 1,
      status: 'SUBMITTING',
    });

    const hostOpenWhileSub = await api(
      `/api/rounds/${round2.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      hostToken
    );
    expect(hostOpenWhileSub.status).toBe(409);
    expect(String(hostOpenWhileSub.json.error)).toMatch(/accepting submissions/i);

    // Submit a track and move Round 1 to VOTING
    await api(
      `/api/rounds/${round1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '4uLU6hMCjMI75M1A2tKUQC',
          trackName: 'Never Gonna Give You Up',
          artistNames: 'Rick Astley',
        }),
      },
      hostToken
    );
    const toVoting = await api(
      `/api/rounds/${round1.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'VOTING' }) },
      hostToken
    );
    expect(toVoting.status).toBe(200);

    // Host cannot open Round 2 while Round 1 is VOTING
    const round2ViewVote = await api(`/api/rounds/${round2.id}`, {}, hostToken);
    expect(round2ViewVote.json.blockingRound).toEqual({
      id: round1.id,
      roundNumber: 1,
      status: 'VOTING',
    });

    const hostOpenWhileVote = await api(
      `/api/rounds/${round2.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      hostToken
    );
    expect(hostOpenWhileVote.status).toBe(409);
    expect(String(hostOpenWhileVote.json.error)).toMatch(/voting/i);

    // Complete Round 1 (RESULTS) -> now Round 2 can be opened
    const toResults = await (async () => { await env.DB.prepare('UPDATE rounds SET voting_deadline = ? WHERE id = ?').bind('2020-01-01T00:00:00.000Z', round1.id).run(); return api(`/api/rounds/${round1.id}`, {}, hostToken); })();
    expect(toResults.status).toBe(200);

    const round2ViewDone = await api(`/api/rounds/${round2.id}`, {}, hostToken);
    expect(round2ViewDone.json.blockingRound).toBeNull();

    const hostOpenAfterDone = await api(
      `/api/rounds/${round2.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      hostToken
    );
    expect(hostOpenAfterDone.status).toBe(200);
    expect((hostOpenAfterDone.json.round as { status: string }).status).toBe('SUBMITTING');

    // Also verify future-kickoff league: Round 2 cannot open while Round 1 is still DRAFT,
    // while Round 1 itself can be opened.
    const futureStart = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const futureLeagueRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Future Kickoff League',
          deadlineMode: 'steady',
          firstRoundStartsAt: futureStart,
          rounds: [{ prompt: 'Future R1' }, { prompt: 'Future R2' }],
        }),
      },
      hostToken
    );
    expect(futureLeagueRes.status).toBe(201);
    const futureLeague = futureLeagueRes.json.league as { id: string };
    const futureDetail = await api(`/api/leagues/${futureLeague.id}`, {}, hostToken);
    const futureRounds = futureDetail.json.rounds as Array<{
      id: string;
      roundNumber: number;
      status: string;
    }>;
    const f1 = futureRounds.find((r) => r.roundNumber === 1)!;
    const f2 = futureRounds.find((r) => r.roundNumber === 2)!;
    expect(f1.status).toBe('DRAFT');
    expect(f2.status).toBe('DRAFT');

    const openF2Early = await api(
      `/api/rounds/${f2.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      hostToken
    );
    expect(openF2Early.status).toBe(409);

    const openF1 = await api(
      `/api/rounds/${f1.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
      hostToken
    );
    expect(openF1.status).toBe(200);
  });

  it('allows only the host to delete a league and only non-host members to leave a league', async () => {
    const hostRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'hostuser', displayName: 'Host User', password: 'secret1' }),
    });
    const hostToken = hostRes.json.token as string;

    const memberRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'memberuser', displayName: 'Member User', password: 'secret2' }),
    });
    const memberToken = memberRes.json.token as string;

    const outsiderRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'outsider', displayName: 'Outsider', password: 'secret3' }),
    });
    const outsiderToken = outsiderRes.json.token as string;

    const createRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Leave & Delete League',
          deadlineMode: 'steady',
          rounds: [{ prompt: 'Round 1' }],
        }),
      },
      hostToken
    );
    expect(createRes.status).toBe(201);
    const league = createRes.json.league as { id: string; inviteCode: string };

    const joinRes = await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      memberToken
    );
    expect(joinRes.status).toBe(200);

    // Member submits a track in the open round
    const detailBefore = await api(`/api/leagues/${league.id}`, {}, memberToken);
    const round1 = (detailBefore.json.rounds as Array<{ id: string }>)[0];
    const subRes = await api(
      `/api/rounds/${round1.id}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '5uLU6hMCjMI75M1A2tKUQD',
          trackName: 'Leaving Song',
          artistNames: 'Artist',
          spotifyUrl: 'https://open.spotify.com/track/5uLU6hMCjMI75M1A2tKUQD',
        }),
      },
      memberToken
    );
    expect(subRes.status).toBe(200);

    // Non-host cannot delete the league
    const memberDeleteRes = await api(
      `/api/leagues/${league.id}`,
      { method: 'DELETE' },
      memberToken
    );
    expect(memberDeleteRes.status).toBe(403);

    // Host cannot leave the league
    const hostLeaveRes = await api(
      `/api/leagues/${league.id}/leave`,
      { method: 'POST' },
      hostToken
    );
    expect(hostLeaveRes.status).toBe(403);

    // Outsider cannot leave the league
    const outsiderLeaveRes = await api(
      `/api/leagues/${league.id}/leave`,
      { method: 'POST' },
      outsiderToken
    );
    expect(outsiderLeaveRes.status).toBe(404);

    // Non-host member can leave the league
    const memberLeaveRes = await api(
      `/api/leagues/${league.id}/leave`,
      { method: 'POST' },
      memberToken
    );
    expect(memberLeaveRes.status).toBe(200);
    expect(memberLeaveRes.json.left).toBe(true);

    // Member no longer sees the league and their in-progress submission was removed
    const memberLeaguesAfter = await api('/api/leagues', {}, memberToken);
    expect((memberLeaguesAfter.json.leagues as unknown[]).length).toBe(0);

    const hostDetailAfterLeave = await api(`/api/leagues/${league.id}`, {}, hostToken);
    expect((hostDetailAfterLeave.json.members as unknown[]).length).toBe(1);
    const roundAfterLeave = (hostDetailAfterLeave.json.rounds as Array<{ submittedCount: number }>)[0];
    expect(roundAfterLeave.submittedCount).toBe(0);

    // Host can delete the league
    const hostDeleteRes = await api(
      `/api/leagues/${league.id}`,
      { method: 'DELETE' },
      hostToken
    );
    expect(hostDeleteRes.status).toBe(200);
    expect(hostDeleteRes.json.deleted).toBe(true);

    const getDeletedRes = await api(`/api/leagues/${league.id}`, {}, hostToken);
    expect(getDeletedRes.status).toBe(404);
    const hostLeaguesAfter = await api('/api/leagues', {}, hostToken);
    expect((hostLeaguesAfter.json.leagues as unknown[]).length).toBe(0);
  });
});
