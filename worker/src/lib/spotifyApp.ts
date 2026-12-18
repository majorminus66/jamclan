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

export const PLACEHOLDER_ARTIST = 'Spotify Track';

/** True when a track summary is missing artist, album, or duration metadata. */
export function isTrackMetadataIncomplete(
  track: Pick<SpotifyTrackSummary, 'artists' | 'album' | 'durationMs'>
): boolean {
  const artists = track.artists?.trim() ?? '';
  return (
    !artists ||
    artists === PLACEHOLDER_ARTIST ||
    artists === 'Unknown Artist' ||
    !track.album?.trim() ||
    !(track.durationMs > 0)
  );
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
    artists: PLACEHOLDER_ARTIST,
    album: '',
    albumArtUrl: data.thumbnail_url ?? '',
    durationMs: 0,
    spotifyUrl,
  };
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function readMetaTag(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${escaped}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match) return decodeHtmlEntities(match[1]).trim();
  }
  return '';
}

/**
 * Credential-free metadata lookup from the public Spotify track page.
 * Track pages expose Open Graph / music tags such as:
 *   og:title        -> track name
 *   og:description  -> "Artist · Album · Song · Year"
 *   music:duration  -> duration in seconds
 *   music:musician_description -> artist name(s)
 */
export async function resolveTrackViaPublicPage(
  trackId: string
): Promise<SpotifyTrackSummary | null> {
  const spotifyUrl = `https://open.spotify.com/track/${trackId}`;
  const res = await fetch(spotifyUrl, {
    headers: {
      Accept: 'text/html',
      'Accept-Language': 'en-US,en;q=0.9',
      // Spotify serves the full meta tags to link-preview crawlers.
      'User-Agent': 'Mozilla/5.0 (compatible; JamClanBot/1.0; +link-preview)',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();

  const name = readMetaTag(html, 'og:title');
  if (!name) return null;

  const description = readMetaTag(html, 'og:description');
  const parts = description
    .split('·')
    .map((p) => p.trim())
    .filter(Boolean);
  // Expected: [artist, album, 'Song', year]. Drop the type label and trailing year.
  const typeIdx = parts.findIndex((p) => /^(song|single|ep|album)$/i.test(p));
  const meaningful = typeIdx >= 0 ? parts.slice(0, typeIdx) : parts.filter((p) => !/^\d{4}$/.test(p));

  const musicianMeta = readMetaTag(html, 'music:musician_description');
  const artists = musicianMeta || meaningful[0] || '';
  const album = meaningful.length >= 2 ? meaningful[meaningful.length - 1] : '';

  const durationSec = Number(readMetaTag(html, 'music:duration'));
  const durationMs = Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0;

  return {
    id: trackId,
    name,
    artists: artists || PLACEHOLDER_ARTIST,
    album,
    albumArtUrl: readMetaTag(html, 'og:image'),
    durationMs,
    spotifyUrl,
  };
}

/** Fill any blank fields of `base` using `extra`, never overwriting real data. */
function mergeTrackMetadata(
  base: SpotifyTrackSummary | null,
  extra: SpotifyTrackSummary | null
): SpotifyTrackSummary | null {
  if (!base) return extra;
  if (!extra) return base;
  const baseArtists = base.artists?.trim();
  return {
    ...base,
    name: base.name?.trim() || extra.name,
    artists:
      baseArtists && baseArtists !== PLACEHOLDER_ARTIST && baseArtists !== 'Unknown Artist'
        ? base.artists
        : extra.artists || base.artists,
    album: base.album?.trim() || extra.album,
    albumArtUrl: base.albumArtUrl?.trim() || extra.albumArtUrl,
    durationMs: base.durationMs > 0 ? base.durationMs : extra.durationMs,
  };
}

async function fetchTrackWithAppToken(
  env: Env,
  trackId: string
): Promise<SpotifyTrackSummary | null> {
  let token = await getAppAccessToken(env);
  if (!token) return null;

  const url = `https://api.spotify.com/v1/tracks/${encodeURIComponent(trackId)}?market=US`;
  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    token = await getAppAccessToken(env, true);
    if (!token) return null;
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (!res.ok) return null;
  const track = (await res.json()) as SpotifyApiTrack;
  return mapTrackObject(track);
}

/**
 * Resolve full track metadata (name, artists, album, art, duration) for a pasted
 * Spotify URL/URI. Tries the Web API first, then fills any gaps from the public
 * track page and oEmbed so we don't fall back to the "Spotify Track" placeholder.
 */
export async function getSpotifyTrackById(
  env: Env,
  trackId: string
): Promise<SpotifyTrackSummary | null> {
  let track: SpotifyTrackSummary | null = null;
  try {
    track = await fetchTrackWithAppToken(env, trackId);
  } catch (err) {
    console.warn('Spotify Web API track lookup failed:', err);
  }
  if (track && !isTrackMetadataIncomplete(track) && track.albumArtUrl) {
    return track;
  }

  try {
    track = mergeTrackMetadata(track, await resolveTrackViaPublicPage(trackId));
  } catch (err) {
    console.warn('Spotify public page lookup failed:', err);
  }
  if (track && !isTrackMetadataIncomplete(track) && track.albumArtUrl) {
    return track;
  }

  try {
    track = mergeTrackMetadata(track, await resolveTrackViaOembed(trackId));
  } catch (err) {
    console.warn('Spotify oEmbed lookup failed:', err);
  }
  return track;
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

function submissionNeedsHydration(s: SubmissionRow): boolean {
  if (!s.spotify_track_id?.trim()) return false;
  return (
    !s.album_art_url?.trim() ||
    isTrackMetadataIncomplete({
      artists: s.artist_names,
      album: s.album_name,
      durationMs: s.duration_ms,
    })
  );
}

export async function hydrateMissingSubmissionArt(
  db: D1Database,
  env: Env,
  submissions: SubmissionRow[]
): Promise<SubmissionRow[]> {
  const missing = submissions.filter(submissionNeedsHydration);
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
    resolved = new Map();
  }

  // Per-track fallback (Web API single lookup → public page → oEmbed) for tracks the
  // batch lookup couldn't fully describe, e.g. pasted links saved as "Spotify Track".
  const stillIncomplete = Array.from(
    new Set(
      missing
        .filter((s) => {
          const t = resolved.get(s.spotify_track_id);
          return !t || !t.albumArtUrl || isTrackMetadataIncomplete(t);
        })
        .map((s) => s.spotify_track_id)
    )
  ).slice(0, 10);
  if (stillIncomplete.length > 0) {
    await Promise.all(
      stillIncomplete.map(async (id) => {
        try {
          const single = await getSpotifyTrackById(env, id);
          const merged = mergeTrackMetadata(resolved.get(id) ?? null, single);
          if (merged) resolved.set(id, merged);
        } catch {
          // Ignore individual lookup failures
        }
      })
    );
  }

  if (resolved.size === 0) {
    return submissions;
  }

  const updates: D1PreparedStatement[] = [];
  const hydrated = submissions.map((s) => {
    if (!submissionNeedsHydration(s)) {
      return s;
    }
    const track = resolved.get(s.spotify_track_id);
    if (!track) {
      return s;
    }

    const currentArtists = s.artist_names?.trim() ?? '';
    const artistIsPlaceholder =
      !currentArtists || currentArtists === PLACEHOLDER_ARTIST || currentArtists === 'Unknown Artist';
    const trackArtists = track.artists?.trim() ?? '';
    const trackArtistUseful =
      Boolean(trackArtists) && trackArtists !== PLACEHOLDER_ARTIST && trackArtists !== 'Unknown Artist';

    const nextArt = s.album_art_url?.trim()
      ? s.album_art_url
      : (track.albumArtUrl ?? '').trim().slice(0, 300);
    const nextDuration = s.duration_ms > 0 ? s.duration_ms : track.durationMs || 0;
    const nextAlbum = s.album_name?.trim() ? s.album_name : (track.album ?? '').trim().slice(0, 140);
    const nextArtists =
      artistIsPlaceholder && trackArtistUseful ? trackArtists.slice(0, 160) : s.artist_names;

    if (
      nextArt === s.album_art_url &&
      nextDuration === s.duration_ms &&
      nextAlbum === s.album_name &&
      nextArtists === s.artist_names
    ) {
      return s;
    }

    updates.push(
      db
        .prepare(
          `UPDATE submissions
           SET album_art_url = ?, duration_ms = ?, album_name = ?, artist_names = ?
           WHERE id = ?`
        )
        .bind(nextArt, nextDuration, nextAlbum, nextArtists, s.id)
    );

    return {
      ...s,
      album_art_url: nextArt,
      duration_ms: nextDuration,
      album_name: nextAlbum,
      artist_names: nextArtists,
    };
  });

  if (updates.length > 0) {
    try {
      await db.batch(updates);
    } catch (err) {
      console.warn('Failed to persist hydrated submission metadata:', err);
    }
  }

  return hydrated;
}
