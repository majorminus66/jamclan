import type { Env, SpotifyTrackSummary } from '../types';

interface CachedAppToken {
  token: string;
  expiresAtMs: number;
}

let cachedToken: CachedAppToken | null = null;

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

async function getAppAccessToken(env: Env): Promise<string | null> {
  const secret = env.SPOTIFY_CLIENT_SECRET?.trim();
  const clientId = env.SPOTIFY_CLIENT_ID?.trim();
  if (!secret || !clientId) {
    return null;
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
    if (res.ok) {
      const track = (await res.json()) as SpotifyApiTrack;
      return mapTrackObject(track);
    }
  }
  return resolveTrackViaOembed(trackId);
}
