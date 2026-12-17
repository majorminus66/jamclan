import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import { getSpotifyTracksByIds, resetSpotifyTokenCache } from '../lib/spotifyApp';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

describe('Spotify batch track lookup & lazy submission art hydration', () => {
  beforeEach(() => {
    resetSpotifyTokenCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetSpotifyTokenCache();
  });

  it('returns an empty map without fetching when SPOTIFY_CLIENT_SECRET is unset', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const env: Env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
    };

    const tracks = await getSpotifyTracksByIds(env, ['4uLU6hMCjMI75M1A2tKUQC']);
    expect(tracks.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('batches in chunks of 50, maps relinked track IDs, and falls back to oEmbed for nulls', async () => {
    const ids = Array.from({ length: 55 }, (_, i) => `track${String(i).padStart(17, '0')}`);
    const relinkedOriginalId = ids[0];
    const relinkedTargetId = 'relinkedtarget00000001';
    const nullFallbackId = ids[1];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://accounts.spotify.com/api/token') {
        return new Response(JSON.stringify({ access_token: 'app-tok-1', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://api.spotify.com/v1/tracks?ids=')) {
        const rawIds = decodeURIComponent(url.split('ids=')[1]).split(',');
        const tracks = rawIds.map((id) => {
          if (id === nullFallbackId) {
            return null;
          }
          if (id === relinkedOriginalId) {
            return {
              id: relinkedTargetId,
              name: 'Relinked Song',
              duration_ms: 210000,
              artists: [{ name: 'Relinked Artist' }],
              album: {
                name: 'Relinked Album',
                images: [
                  { url: 'https://i.scdn.co/image/large', width: 640, height: 640 },
                  { url: 'https://i.scdn.co/image/medium', width: 300, height: 300 },
                ],
              },
            };
          }
          return {
            id,
            name: `Song ${id}`,
            duration_ms: 180000,
            artists: [{ name: 'Artist' }],
            album: {
              name: 'Album',
              images: [{ url: `https://i.scdn.co/image/${id}`, width: 640, height: 640 }],
            },
          };
        });
        return new Response(JSON.stringify({ tracks }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://open.spotify.com/oembed?')) {
        return new Response(
          JSON.stringify({
            title: 'Fallback OEmbed Track',
            thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/oembed-thumb',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const env: Env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      SPOTIFY_CLIENT_SECRET: 'test-secret',
    };

    const map = await getSpotifyTracksByIds(env, [...ids, relinkedOriginalId]);

    // 1 token + 2 batch /v1/tracks requests (50 + 5) + 1 oEmbed fallback = 4 calls
    const batchCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith('https://api.spotify.com/v1/tracks?ids=')
    );
    expect(batchCalls).toHaveLength(2);
    expect(decodeURIComponent(String(batchCalls[0][0]).split('ids=')[1]).split(',')).toHaveLength(50);
    expect(decodeURIComponent(String(batchCalls[1][0]).split('ids=')[1]).split(',')).toHaveLength(5);

    expect(map.get(relinkedOriginalId)?.albumArtUrl).toBe('https://i.scdn.co/image/medium');
    expect(map.get(relinkedTargetId)?.albumArtUrl).toBe('https://i.scdn.co/image/medium');
    expect(map.get(nullFallbackId)?.albumArtUrl).toBe(
      'https://image-cdn-ak.spotifycdn.com/image/oembed-thumb'
    );
    expect(map.get(ids[54])?.albumArtUrl).toBe(`https://i.scdn.co/image/${ids[54]}`);
  });

  it('lazily hydrates missing album art on GET /api/rounds/:roundId and persists it to D1', async () => {
    const db = createSqliteD1();
    const app = createApp();
    const env: Env = {
      DB: db,
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      SPOTIFY_CLIENT_SECRET: 'test-secret',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };

    async function api(path: string, init: RequestInit = {}, token?: string) {
      const headers = new Headers(init.headers);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await app.fetch(new Request(`http://127.0.0.1:8787${path}`, { ...init, headers }), env);
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    }

    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'ared56', displayName: 'ared56', password: 'secret1' }),
    });
    const token = reg.json.token as string;

    const leagueRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Historical Backfill Test',
          rounds: [{ prompt: 'Round 1' }],
        }),
      },
      token
    );
    const league = leagueRes.json.league as { id: string };
    const detail = await api(`/api/leagues/${league.id}`, {}, token);
    const roundId = (detail.json.rounds as Array<{ id: string }>)[0].id;

    const trackId = '4uLU6hMCjMI75M1A2tKUQC';
    await api(
      `/api/rounds/${roundId}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: trackId,
          trackName: 'I Hear Them All',
          artistNames: 'Old Crow Medicine Show',
          albumName: '',
          albumArtUrl: '',
          durationMs: 0,
        }),
      },
      token
    );

    await api(
      `/api/rounds/${roundId}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'VOTING' }) },
      token
    );
    await (async () => { await db.prepare('UPDATE rounds SET voting_deadline = ? WHERE id = ?').bind('2020-01-01T00:00:00.000Z', roundId).run(); return api(`/api/rounds/${roundId}`, {}, token); })();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://accounts.spotify.com/api/token') {
        return new Response(JSON.stringify({ access_token: 'app-tok-hydrate', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://api.spotify.com/v1/tracks?ids=')) {
        return new Response(
          JSON.stringify({
            tracks: [
              {
                id: trackId,
                name: 'I Hear Them All',
                duration_ms: 194000,
                artists: [{ name: 'Old Crow Medicine Show' }],
                album: {
                  name: 'Big Iron World',
                  images: [
                    { url: 'https://i.scdn.co/image/large-art', width: 640, height: 640 },
                    { url: 'https://i.scdn.co/image/medium-art', width: 300, height: 300 },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // First GET in RESULTS hydrates art, duration, and albumName and persists to D1
    const firstGet = await api(`/api/rounds/${roundId}`, {}, token);
    expect(firstGet.status).toBe(200);
    const firstResults = firstGet.json.results as Array<{
      albumArtUrl: string;
      durationMs: number;
      albumName: string;
    }>;
    expect(firstResults).toHaveLength(1);
    expect(firstResults[0].albumArtUrl).toBe('https://i.scdn.co/image/medium-art');
    expect(firstResults[0].durationMs).toBe(194000);
    expect(firstResults[0].albumName).toBe('Big Iron World');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const dbRow = await db
      .prepare('SELECT album_art_url, duration_ms, album_name FROM submissions WHERE round_id = ?')
      .bind(roundId)
      .first<{ album_art_url: string; duration_ms: number; album_name: string }>();
    expect(dbRow).toEqual({
      album_art_url: 'https://i.scdn.co/image/medium-art',
      duration_ms: 194000,
      album_name: 'Big Iron World',
    });

    // Second GET makes ZERO Spotify fetch calls because D1 is already populated
    fetchMock.mockClear();
    const secondGet = await api(`/api/rounds/${roundId}`, {}, token);
    expect(secondGet.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    const secondResults = secondGet.json.results as Array<{ albumArtUrl: string }>;
    expect(secondResults[0].albumArtUrl).toBe('https://i.scdn.co/image/medium-art');
  });

  it('returns 200 gracefully when Spotify fails during lazy hydration', async () => {
    const db = createSqliteD1();
    const app = createApp();
    const env: Env = {
      DB: db,
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      SPOTIFY_CLIENT_SECRET: 'test-secret',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };

    async function api(path: string, init: RequestInit = {}, token?: string) {
      const headers = new Headers(init.headers);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await app.fetch(new Request(`http://127.0.0.1:8787${path}`, { ...init, headers }), env);
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    }

    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'usererr', displayName: 'User Err', password: 'secret1' }),
    });
    const token = reg.json.token as string;
    const leagueRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({ name: 'Resilient League', rounds: [{ prompt: 'Round 1' }] }),
      },
      token
    );
    const leagueId = (leagueRes.json.league as { id: string }).id;
    const detail = await api(`/api/leagues/${leagueId}`, {}, token);
    const roundId = (detail.json.rounds as Array<{ id: string }>)[0].id;

    await api(
      `/api/rounds/${roundId}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify({
          slotIndex: 0,
          spotifyTrackId: '4uLU6hMCjMI75M1A2tKUQC',
          trackName: 'Still Works',
          artistNames: 'Artist',
          albumArtUrl: '',
        }),
      },
      token
    );
    await api(`/api/rounds/${roundId}`, { method: 'PATCH', body: JSON.stringify({ status: 'VOTING' }) }, token);
    await (async () => { await db.prepare('UPDATE rounds SET voting_deadline = ? WHERE id = ?').bind('2020-01-01T00:00:00.000Z', roundId).run(); return api(`/api/rounds/${roundId}`, {}, token); })();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Spotify Upstream Error', { status: 500 }))
    );

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await api(`/api/rounds/${roundId}`, {}, token);
    warnSpy.mockRestore();

    expect(res.status).toBe(200);
    const results = res.json.results as Array<{ trackName: string; albumArtUrl: string }>;
    expect(results).toHaveLength(1);
    expect(results[0].trackName).toBe('Still Works');
    expect(results[0].albumArtUrl).toBe('');
  });

  it('short-circuits batching on HTTP 429 and resolves tracks via oEmbed fallback', async () => {
    const ids = Array.from({ length: 55 }, (_, i) => `quota${String(i).padStart(17, '0')}`);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://accounts.spotify.com/api/token') {
        return new Response(JSON.stringify({ access_token: 'app-tok-429', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://api.spotify.com/v1/tracks?ids=')) {
        return new Response(
          JSON.stringify({ error: { status: 429, message: 'Too many requests' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://open.spotify.com/oembed?')) {
        const match = /track%2F([A-Za-z0-9]+)/.exec(url);
        const tid = match ? match[1] : 'unknown';
        return new Response(
          JSON.stringify({
            title: `OEmbed ${tid}`,
            thumbnail_url: `https://image-cdn-fa.spotifycdn.com/image/${tid}`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const env: Env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      SPOTIFY_CLIENT_SECRET: 'test-secret',
    };

    const map = await getSpotifyTracksByIds(env, ids);

    const batchCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith('https://api.spotify.com/v1/tracks?ids=')
    );
    expect(batchCalls).toHaveLength(1);

    const oembedCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith('https://open.spotify.com/oembed?')
    );
    expect(oembedCalls).toHaveLength(25);
    expect(map.get(ids[0])?.albumArtUrl).toBe(
      `https://image-cdn-fa.spotifycdn.com/image/${ids[0]}`
    );
    expect(map.get(ids[24])?.albumArtUrl).toBe(
      `https://image-cdn-fa.spotifycdn.com/image/${ids[24]}`
    );
  });
});
