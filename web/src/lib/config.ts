export const SPOTIFY_CLIENT_ID =
  (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim() ||
  '06d21013f8d24f409ce9a3d0236e2a15';

export const GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

export const API_BASE_URL =
  ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '');

export function getSpotifyRedirectUri(): string {
  const base = (import.meta.env.BASE_URL as string | undefined) || '/jamclan/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${window.location.origin}${normalizedBase}`;
}

export function buildInviteLink(inviteCode: string): string {
  const base = (import.meta.env.BASE_URL as string | undefined) || '/jamclan/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${window.location.origin}${normalizedBase}#/?join=${encodeURIComponent(inviteCode)}`;
}

export function normalizeInviteCodeInput(raw: string): string {
  let candidate = raw.trim();
  const match = /[?&#]join=([^&#\s]+)/i.exec(candidate);
  if (match) {
    try {
      candidate = decodeURIComponent(match[1]);
    } catch {
      candidate = match[1];
    }
  }
  return candidate.replace(/[\s\u200B-\u200D\uFEFF-]+/g, '').toUpperCase();
}

