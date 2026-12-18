import { getSpotifyRedirectUri, SPOTIFY_CLIENT_ID } from './config';
import type { SpotifyTrackSummary } from './types';

const SPOTIFY_SESSION_KEY = 'jamclan_spotify_session';
const PKCE_VERIFIER_KEY = 'jamclan_spotify_pkce_verifier';
const PKCE_STATE_KEY = 'jamclan_spotify_pkce_state';
const PKCE_RETURN_HASH_KEY = 'jamclan_spotify_return_hash';

const SCOPES = 'playlist-modify-public playlist-modify-private';

export interface SpotifySession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  profileId: string;
  profileName: string;
}

function generateRandomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getStoredSpotifySession(): SpotifySession | null {
  try {
    const raw = localStorage.getItem(SPOTIFY_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SpotifySession;
  } catch {
    return null;
  }
}

export function disconnectSpotify(): void {
  localStorage.removeItem(SPOTIFY_SESSION_KEY);
}

export async function startSpotifyLogin(): Promise<void> {
  const verifier = generateRandomString(64);
  const state = generateRandomString(24);
  const challenge = await sha256Base64Url(verifier);

  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_KEY, state);
  sessionStorage.setItem(PKCE_RETURN_HASH_KEY, window.location.hash || '#/');

  const authUrl = new URL('https://accounts.spotify.com/authorize');
  authUrl.searchParams.set('client_id', SPOTIFY_CLIENT_ID);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', getSpotifyRedirectUri());
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('scope', SCOPES);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', challenge);

  window.location.assign(authUrl.toString());
}

async function fetchSpotifyProfile(accessToken: string): Promise<{ id: string; name: string }> {
  const res = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 403) {
    throw new Error(
      'Spotify returned 403 Forbidden. In Spotify Personal tier, ensure you are the app owner (with Premium) or added in User Management.'
    );
  }
  if (!res.ok) {
    return { id: 'spotify', name: 'Spotify Host' };
  }
  const profile = (await res.json()) as { id?: string; display_name?: string };
  return {
    id: profile.id || 'spotify',
    name: profile.display_name || profile.id || 'Spotify Host',
  };
}

export async function handleSpotifyCallback(): Promise<{
  handled: boolean;
  session?: SpotifySession;
  error?: string;
}> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const errorParam = params.get('error');
  const returnedState = params.get('state');

  if (!code && !errorParam) {
    return { handled: false };
  }

  const returnHash = sessionStorage.getItem(PKCE_RETURN_HASH_KEY) || window.location.hash || '#/';
  const cleanUrl = `${window.location.pathname}${returnHash}`;

  const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_RETURN_HASH_KEY);

  window.history.replaceState({}, '', cleanUrl);

  if (errorParam) {
    return { handled: true, error: `Spotify login canceled or failed: ${errorParam}` };
  }

  if (!code || !verifier || !expectedState || returnedState !== expectedState) {
    return { handled: true, error: 'Spotify authorization state mismatch. Please try connecting again.' };
  }

  const body = new URLSearchParams();
  body.set('grant_type', 'authorization_code');
  body.set('code', code);
  body.set('redirect_uri', getSpotifyRedirectUri());
  body.set('client_id', SPOTIFY_CLIENT_ID);
  body.set('code_verifier', verifier);

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const text = await tokenRes.text().catch(() => '');
    return {
      handled: true,
      error: `Failed to exchange Spotify token (${tokenRes.status}). ${text.slice(0, 120)}`,
    };
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  try {
    const profile = await fetchSpotifyProfile(tokenData.access_token);
    const session: SpotifySession = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + Math.max(60, (tokenData.expires_in ?? 3600) - 60) * 1000,
      profileId: profile.id,
      profileName: profile.name,
    };
    localStorage.setItem(SPOTIFY_SESSION_KEY, JSON.stringify(session));
    return { handled: true, session };
  } catch (err) {
    return {
      handled: true,
      error: err instanceof Error ? err.message : 'Could not verify Spotify user profile.',
    };
  }
}

export async function getValidSpotifyToken(): Promise<string | null> {
  const session = getStoredSpotifySession();
  if (!session) return null;

  if (session.expiresAt > Date.now() + 30_000) {
    return session.accessToken;
  }

  if (!session.refreshToken) {
    disconnectSpotify();
    return null;
  }

  const body = new URLSearchParams();
  body.set('grant_type', 'refresh_token');
  body.set('refresh_token', session.refreshToken);
  body.set('client_id', SPOTIFY_CLIENT_ID);

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    disconnectSpotify();
    return null;
  }

  const refreshed = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const nextSession: SpotifySession = {
    ...session,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + Math.max(60, (refreshed.expires_in ?? 3600) - 60) * 1000,
  };
  localStorage.setItem(SPOTIFY_SESSION_KEY, JSON.stringify(nextSession));
  return nextSession.accessToken;
}

async function parseSpotifyError(res: Response, fallback: string): Promise<string> {
  const raw = await res.text().catch(() => '');
  let parsed: { error?: { message?: string }; reason?: string } | null = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }

  if (res.status === 403) {
    return 'Spotify returned 403 Forbidden. Check that your Spotify account owns this Developer App (with Spotify Premium) or is allowlisted in User Management.';
  }
  if (res.status === 429) {
    if (parsed?.reason === 'QUOTA_EXCEEDED') {
      return 'Spotify Personal-tier API quota exceeded. Wait a little while and retry.';
    }
    return 'Spotify rate limit hit. Please wait a few seconds and try again.';
  }
  return parsed?.error?.message || fallback;
}

export async function createRoundPlaylist(params: {
  name: string;
  description: string;
  trackIds: string[];
}): Promise<{ id: string; url: string }> {
  const token = await getValidSpotifyToken();
  if (!token) {
    throw new Error('Connect your Spotify account first to generate the playlist.');
  }

  // Uses Feb 2026 Spotify endpoint: POST /v1/me/playlists (NOT /users/{id}/playlists)
  const createRes = await fetch('https://api.spotify.com/v1/me/playlists', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: params.name.slice(0, 100),
      description: params.description.slice(0, 300),
      public: true,
    }),
  });

  if (!createRes.ok) {
    throw new Error(await parseSpotifyError(createRes, 'Failed to create Spotify playlist.'));
  }

  const playlist = (await createRes.json()) as {
    id: string;
    external_urls?: { spotify?: string };
  };

  const uris = params.trackIds.map((id) => `spotify:track:${id}`);
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    // Uses Feb 2026 Spotify endpoint: POST /v1/playlists/{id}/items (NOT /tracks)
    const addRes = await fetch(
      `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlist.id)}/items`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uris: chunk }),
      }
    );

    if (!addRes.ok) {
      throw new Error(
        await parseSpotifyError(addRes, 'Created playlist, but failed adding tracks.')
      );
    }
  }

  return {
    id: playlist.id,
    url: playlist.external_urls?.spotify || `https://open.spotify.com/playlist/${playlist.id}`,
  };
}

export async function searchSpotifyWithUserToken(
  query: string,
  options: { throwOnError?: boolean } = {}
): Promise<SpotifyTrackSummary[]> {
  const token = await getValidSpotifyToken();
  if (!token) {
    if (options.throwOnError) throw new Error('Spotify session expired (401) — reconnect Spotify.');
    return [];
  }

  const url = new URL('https://api.spotify.com/v1/search');
  url.searchParams.set('q', query);
  url.searchParams.set('type', 'track');
  url.searchParams.set('limit', '10');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    if (options.throwOnError) throw new Error(`Spotify search failed (${res.status}).`);
    return [];
  }

  const data = (await res.json()) as {
    tracks?: {
      items?: Array<{
        id: string;
        name: string;
        duration_ms: number;
        external_urls?: { spotify?: string };
        artists?: Array<{ name: string }>;
        album?: { name?: string; images?: Array<{ url: string }> };
      }>;
    };
  };

  return (data.tracks?.items ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    artists: (t.artists ?? []).map((a) => a.name).join(', ') || 'Unknown Artist',
    album: t.album?.name ?? '',
    albumArtUrl: t.album?.images?.[1]?.url ?? t.album?.images?.[0]?.url ?? '',
    durationMs: t.duration_ms ?? 0,
    spotifyUrl: t.external_urls?.spotify ?? `https://open.spotify.com/track/${t.id}`,
  }));
}

/** Look up one track's full metadata with the connected user's Spotify token. */
export async function getSpotifyTrackWithUserToken(
  trackId: string
): Promise<SpotifyTrackSummary | null> {
  const token = await getValidSpotifyToken();
  if (!token) return null;

  const res = await fetch(`https://api.spotify.com/v1/tracks/${encodeURIComponent(trackId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;

  const t = (await res.json()) as {
    id: string;
    name: string;
    duration_ms: number;
    external_urls?: { spotify?: string };
    artists?: Array<{ name: string }>;
    album?: { name?: string; images?: Array<{ url: string }> };
  };
  return {
    id: t.id,
    name: t.name,
    artists: (t.artists ?? []).map((a) => a.name).join(', ') || 'Unknown Artist',
    album: t.album?.name ?? '',
    albumArtUrl: t.album?.images?.[1]?.url ?? t.album?.images?.[0]?.url ?? '',
    durationMs: t.duration_ms ?? 0,
    spotifyUrl: t.external_urls?.spotify ?? `https://open.spotify.com/track/${t.id}`,
  };
}
