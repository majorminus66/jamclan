import type { Env, SpotifyTrackSummary, SubmissionRow } from '../types';

interface CachedAppToken {
  token: string;
  expiresAtMs: number;
}

let cachedToken: CachedAppToken | null = null;

export function resetSpotifyTokenCache(): void {
  cachedToken = null;
}

interface SpotifyApiImage {
  url: string;
  width: number | null;
  height: number | null;
}

interface SpotifyApiTrack {
  id: string;
  name: string;
  duration_ms: number;
  external_urls?: { spotify?: string };
  artists?: Array<{ name: string }>;
  album?: {
    name?: string;
    images?: SpotifyApiImage[];
  };
}

export function parseSpotifyTrackId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // spotify:track:<22charId>
  const uriMatch = /^spotify:track:([A-Za-z0-9]{10,40})$/.exec(trimmed);
  if (uriMatch) return uriMatch[1];

  // Raw ID (typically 22 base62 chars)
  if (/^[A-Za-z0-9]{22}$/.test(trimmed)) {
    return trimmed;
  }

  // https://open.spotify.com/track/<id>?si=... or /intl-en/track/<id>
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.endsWith('spotify.com')) {
      const segments = parsed.pathname.split('/').filter(Boolean);
      const trackIdx = segments.indexOf('track');
      if (trackIdx !== -1 && segments[trackIdx + 1]) {
        const candidate = segments[trackIdx + 1];
        if (/^[A-Za-z0-9]{10,40}$/.test(candidate)) {
          return candidate;
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

function mapTrackObject(track: SpotifyApiTrack): SpotifyTrackSummary {
  const images = track.album?.images ?? [];
  const preferredImage = images[1]?.url ?? images[0]?.url ?? '';
  return {
    id: track.id,
    name: track.name,
    artists: (track.artists ?? []).map((a) => a.name).join(', ') || 'Unknown Artist',
    album: track.album?.name ?? '',
    albumArtUrl: preferredImage,
    durationMs: track.duration_ms ?? 0,
    spotifyUrl: track.external_urls?.spotify ?? `https://open.spotify.com/track/${track.id}`,
  };
}

async function getAppAccessToken(env: Env, forceRefresh = false): Promise<string | null> {
  const secret = env.SPOTIFY_CLIENT_SECRET?.trim();
  const clientId = env.SPOTIFY_CLIENT_ID?.trim();
  if (!secret || !clientId) {
    return null;
  }

  if (forceRefresh) {
    cachedToken = null;
  }

  if (cachedToken && cachedToken.expiresAtMs > Date.now() + 60_000) {
    return cachedToken.token;
  }

  const credentials = btoa(`${clientId}:${secret}`);
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Spotify token request failed (${res.status}): ${body.slice(0, 160)}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: data.access_token,
    expiresAtMs: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000,
  };
  return cachedToken.token;
}

export async function searchSpotifyTracks(
  env: Env,
  query: string
): Promise<{ configured: boolean; tracks: SpotifyTrackSummary[]; warning?: string }> {
  const token = await getAppAccessToken(env);
  if (!token) {
    return {
      configured: false,
      tracks: [],
      warning:
        'Spotify search proxy is awaiting SPOTIFY_CLIENT_SECRET. You can still paste any Spotify track link or connect host Spotify.',
    };
  }

  const url = new URL('https://api.spotify.com/v1/search');
  url.searchParams.set('q', query);
  url.searchParams.set('type', 'track');
  url.searchParams.set('limit', '10'); // Feb 2026 Personal tier max limit is 10
  url.searchParams.set('market', 'US');

  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    if (res.status === 401) {
      cachedToken = null;
    }
    const errText = await res.text().catch(() => '');
    throw new Error(`Spotify search error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    tracks?: { items?: SpotifyApiTrack[] };
  };
  const tracks = (data.tracks?.items ?? []).map(mapTrackObject);
  return { configured: true, tracks };
}

export async function resolveTrackViaOembed(trackId: string): Promise<SpotifyTrackSummary | null> {
  const spotifyUrl = `https://open.spotify.com/track/${trackId}`;
  const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(spotifyUrl)}`;
  const res = await fetch(oembedUrl);
  if (!res.ok) return null;

  const data = (await res.json()) as {
    title?: string;
    thumbnail_url?: string;
  };
  const rawTitle = (data.title ?? '').trim();
  if (!rawTitle) return null;

  return {
    id: trackId,
    name: rawTitle,
    artists: 'Spotify Track',
    album: '',
    albumArtUrl: data.thumbnail_url ?? '',
    durationMs: 0,
    spotifyUrl,
  };
}

export async function getSpotifyTrackById(
  env: Env,
  trackId: string
): Promise<SpotifyTrackSummary | null> {
  const token = await getAppAccessToken(env);
  if (token) {
    const res = await fetch(`https://api.spotify.com/v1/tracks/${encodeURIComponent(trackId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      cachedToken = null;
    }
    if (res.ok) {
      const track = (await res.json()) as SpotifyApiTrack;
      return mapTrackObject(track);
    }
  }
  return resolveTrackViaOembed(trackId);
}

export async function getSpotifyTracksByIds(
  env: Env,
  trackIds: string[]
): Promise<Map<string, SpotifyTrackSummary>> {
  const result = new Map<string, SpotifyTrackSummary>();
  const uniqueIds = Array.from(
    new Set(
      trackIds
        .map((id) => id.trim())
        .filter((id) => /^[A-Za-z0-9]{10,40}$/.test(id))
    )
  );
  if (uniqueIds.length === 0) {
    return result;
  }

  let token = await getAppAccessToken(env);
  if (!token) {
    return result;
  }

  for (let offset = 0; offset < uniqueIds.length; offset += 50) {
    const chunk = uniqueIds.slice(offset, offset + 50);
    const url = `https://api.spotify.com/v1/tracks?ids=${chunk.map(encodeURIComponent).join(',')}`;

    let res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (res.status === 401) {
      const refreshed = await getAppAccessToken(env, true);
      if (!refreshed) {
        break;
      }
      token = refreshed;
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
    }

    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        break;
      }
      continue;
    }

    const data = (await res.json()) as {
      tracks?: Array<SpotifyApiTrack | null>;
    };
    const tracks = data.tracks ?? [];
    for (let i = 0; i < chunk.length; i++) {
      const raw = tracks[i];
      if (!raw) continue;
      const mapped = mapTrackObject(raw);
      result.set(chunk[i], mapped);
      if (mapped.id) {
        result.set(mapped.id, mapped);
      }
    }
  }

  const stillMissing = uniqueIds.filter((id) => !result.get(id)?.albumArtUrl).slice(0, 25);
  if (stillMissing.length > 0) {
    await Promise.all(
      stillMissing.map(async (id) => {
        try {
          const oembedTrack = await resolveTrackViaOembed(id);
          if (oembedTrack?.albumArtUrl) {
            result.set(id, oembedTrack);
          }
        } catch {
          // Ignore individual oEmbed failures
        }
      })
    );
  }

  return result;
}

export async function hydrateMissingSubmissionArt(
  db: D1Database,
  env: Env,
  submissions: SubmissionRow[]
): Promise<SubmissionRow[]> {
  const missing = submissions.filter(
    (s) => !s.album_art_url?.trim() && Boolean(s.spotify_track_id?.trim())
  );
  if (missing.length === 0) {
    return submissions;
  }

  let resolved: Map<string, SpotifyTrackSummary>;
  try {
    resolved = await getSpotifyTracksByIds(
      env,
      missing.map((s) => s.spotify_track_id)
    );
  } catch (err) {
    console.warn('Lazy Spotify art hydration failed:', err);
    return submissions;
  }

  if (resolved.size === 0) {
    return submissions;
  }

  const updates: D1PreparedStatement[] = [];
  const hydrated = submissions.map((s) => {
    if (s.album_art_url?.trim()) {
      return s;
    }
    const track = resolved.get(s.spotify_track_id);
    if (!track?.albumArtUrl) {
      return s;
    }

    const nextArt = track.albumArtUrl.trim().slice(0, 300);
    const nextDuration = s.duration_ms > 0 ? s.duration_ms : track.durationMs;
    const nextAlbum = s.album_name?.trim() ? s.album_name : track.album.trim().slice(0, 140);

    updates.push(
      db
        .prepare(
          `UPDATE submissions
           SET album_art_url = ?, duration_ms = ?, album_name = ?
           WHERE id = ? AND (album_art_url IS NULL OR TRIM(album_art_url) = '')`
        )
        .bind(nextArt, nextDuration, nextAlbum, s.id)
    );

    return {
      ...s,
      album_art_url: nextArt,
      duration_ms: nextDuration,
      album_name: nextAlbum,
    };
  });

  if (updates.length > 0) {
    try {
      await db.batch(updates);
    } catch (err) {
      console.warn('Failed to persist hydrated submission art:', err);
    }
  }

  return hydrated;
}
