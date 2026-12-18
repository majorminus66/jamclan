import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import { resetSpotifyTokenCache } from '../lib/spotifyApp';
import { summarizeUserRelationships, type PairMetricAccumulator } from '../lib/relationships';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

describe('Submission guards, metadata enrichment & fresh API responses', () => {
  let app: ReturnType<typeof createApp>;
  let env: Env;

  beforeEach(() => {
    resetSpotifyTokenCache();
    app = createApp();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetSpotifyTokenCache();
  });

  async function api(path: string, init: RequestInit = {}, token?: string) {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const req = new Request(`http://127.0.0.1:8787${path}`, { ...init, headers });
    const res = await app.fetch(req, env);
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json, headers: res.headers };
  }

  async function setupLeague() {
    const u1 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'maya', displayName: 'Maya', password: 'secret1' }),
    });
    const token1 = u1.json.token as string;
    const u2 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'leo', displayName: 'Leo', password: 'secret2' }),
    });
    const token2 = u2.json.token as string;

    const created = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Dup Guard League',
          songsPerRound: 2,
          pointsPerRound: 10,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          deadlineMode: 'steady',
          rounds: [{ prompt: 'Round one' }, { prompt: 'Round two' }],
        }),
      },
      token1
    );
    const league = created.json.league as { id: string; inviteCode: string };
    await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      token2
    );
    const detail = await api(`/api/leagues/${league.id}`, {}, token1);
    const rounds = (detail.json.rounds as Array<{ id: string; roundNumber: number; status: string }>)
      .slice()
      .sort((a, b) => a.roundNumber - b.roundNumber);
    if (rounds[0].status !== 'SUBMITTING') {
      await api(
        `/api/rounds/${rounds[0].id}`,
        { method: 'PATCH', body: JSON.stringify({ status: 'SUBMITTING' }) },
        token1
      );
    }
    return { token1, token2, leagueId: league.id, round1: rounds[0], round2: rounds[1] };
  }

  function submit(roundId: string, token: string, trackId: string, slotIndex = 0, extra = {}) {
    return api(
      `/api/rounds/${roundId}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex,
          spotifyTrackId: trackId,
          trackName: 'Some Song',
          artistNames: 'Some Artist',
          albumName: 'Some Album',
          albumArtUrl: 'https://i.scdn.co/image/abc',
          durationMs: 200000,
          ...extra,
        }),
      },
      token
    );
  }

  it('rejects duplicate tracks in the same round (other player or own other slot) with a clear error', async () => {
    const { token1, token2, round1 } = await setupLeague();

    expect((await submit(round1.id, token1, '4uLU6hMCjMI75M1A2tKUQC')).status).toBe(200);

    const otherPlayer = await submit(round1.id, token2, '4uLU6hMCjMI75M1A2tKUQC');
    expect(otherPlayer.status).toBe(409);
    expect(otherPlayer.json.code).toBe('DUPLICATE_TRACK_ROUND');
    expect(String(otherPlayer.json.error)).toMatch(/already been submitted this round/i);

    const ownOtherSlot = await submit(round1.id, token1, '4uLU6hMCjMI75M1A2tKUQC', 1);
    expect(ownOtherSlot.status).toBe(409);
    expect(String(ownOtherSlot.json.error)).toMatch(/another slot/i);

    // Re-saving the same track in the same slot (e.g. editing the comment) is allowed
    expect((await submit(round1.id, token1, '4uLU6hMCjMI75M1A2tKUQC')).status).toBe(200);
  });

  it('rejects a track already submitted in an earlier round of the same league', async () => {
    const { token1, token2, round1, round2 } = await setupLeague();
    expect((await submit(round1.id, token1, '7MXVkk9YMctZqd1Srtv4MB')).status).toBe(200);

    // Fast-forward: round 1 finished, round 2 accepting submissions
    await env.DB.prepare("UPDATE rounds SET status = 'RESULTS' WHERE id = ?").bind(round1.id).run();
    await env.DB.prepare(
      "UPDATE rounds SET status = 'SUBMITTING', opens_at = ?, submission_deadline = ?, voting_deadline = ? WHERE id = ?"
    )
      .bind(
        new Date().toISOString(),
        new Date(Date.now() + 86_400_000).toISOString(),
        new Date(Date.now() + 2 * 86_400_000).toISOString(),
        round2.id
      )
      .run();

    const reused = await submit(round2.id, token2, '7MXVkk9YMctZqd1Srtv4MB');
    expect(reused.status).toBe(409);
    expect(reused.json.code).toBe('DUPLICATE_TRACK_LEAGUE');
    expect(String(reused.json.error)).toMatch(/Round 1/);

    expect((await submit(round2.id, token2, '0VjIjW4GlUZAMYd2vXMi3b')).status).toBe(200);
  });

  it('fills artist, album and duration for pasted links that arrive with placeholder metadata', async () => {
    const { token1, round1 } = await setupLeague();
    const trackId = '0VjIjW4GlUZAMYd2vXMi3b';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `https://open.spotify.com/track/${trackId}`) {
        return new Response(
          `<html><head>
            <meta property="og:title" content="Blinding Lights" />
            <meta property="og:description" content="The Weeknd · After Hours · Song · 2020" />
            <meta property="og:image" content="https://i.scdn.co/image/blinding" />
            <meta name="music:duration" content="200" />
            <meta name="music:musician_description" content="The Weeknd" />
          </head></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await submit(round1.id, token1, trackId, 0, {
      trackName: 'Blinding Lights',
      artistNames: 'Spotify Track',
      albumName: '',
      durationMs: 0,
    });
    expect(res.status).toBe(200);
    const saved = res.json.submission as Record<string, unknown>;
    expect(saved.artistNames).toBe('The Weeknd');
    expect(saved.albumName).toBe('After Hours');
    expect(saved.durationMs).toBe(200000);

    const resolved = await api(
      `/api/spotify/resolve?input=${encodeURIComponent(`spotify:track:${trackId}`)}`,
      {},
      token1
    );
    expect(resolved.status).toBe(200);
    expect(resolved.json.track).toMatchObject({
      name: 'Blinding Lights',
      artists: 'The Weeknd',
      album: 'After Hours',
      durationMs: 200000,
    });
  });

  it('marks API responses as non-cacheable so reloads always fetch fresh state', async () => {
    const { token1, leagueId, round1 } = await setupLeague();
    await submit(round1.id, token1, '4uLU6hMCjMI75M1A2tKUQC');

    const detail = await api(`/api/leagues/${leagueId}`, {}, token1);
    expect(detail.headers.get('Cache-Control')).toMatch(/no-store/);
    const current = (detail.json.rounds as Array<{ id: string; submittedCount: number }>).find(
      (r) => r.id === round1.id
    );
    expect(current?.submittedCount).toBe(1);

    const roundView = await api(`/api/rounds/${round1.id}`, {}, token1);
    expect(roundView.headers.get('Cache-Control')).toMatch(/no-store/);
  });
});

describe('Greatest Critic', () => {
  const identity = (id: string) => ({
    userId: id,
    username: id,
    displayName: id.toUpperCase(),
    avatarHue: 200,
    avatarUrl: null,
  });

  function incoming(
    from: string,
    pointsGiven: number,
    upvotesGiven: number,
    downvotesGiven: number
  ): PairMetricAccumulator {
    return {
      userId: from,
      otherUserId: 'me',
      pointsGiven,
      upvotesGiven,
      downvotesGiven,
      roundsScored: 3,
      sharedTracks: 0,
      sumX: 0,
      sumY: 0,
      sumX2: 0,
      sumY2: 0,
      sumXY: 0,
    };
  }

  it('picks the player with the lowest NET points awarded, not the most downvotes', () => {
    const users = new Map(['me', 'fan', 'harsh', 'stingy'].map((id) => [id, identity(id)]));
    const summary = summarizeUserRelationships(
      'me',
      [
        incoming('fan', 12, 12, 0),
        // Lots of downvotes but also lots of upvotes: net +6
        incoming('harsh', 6, 9, 3),
        // No downvotes, but only +1 net in total
        incoming('stingy', 1, 1, 0),
      ],
      users
    );
    expect(summary.biggestFan?.userId).toBe('fan');
    expect(summary.greatestCritic?.userId).toBe('stingy');
    expect(summary.greatestCritic?.points).toBe(1);
  });

  it('does not break net-point ties by downvote count', () => {
    const users = new Map(['me', 'fan', 'a', 'b'].map((id) => [id, identity(id)]));
    const summary = summarizeUserRelationships(
      'me',
      [incoming('fan', 10, 10, 0), incoming('b', 2, 4, 2), incoming('a', 2, 2, 0)],
      users
    );
    // Same net total (+2) → deterministic name order, not "most downvotes"
    expect(summary.greatestCritic?.userId).toBe('a');
  });
});
