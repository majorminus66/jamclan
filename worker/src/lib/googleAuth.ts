const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface GoogleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwksCache {
  keys: GoogleJwk[];
  expiresAtMs: number;
}

export interface VerifiedGoogleClaims {
  sub: string;
  email: string | null;
  name: string | null;
  picture: string | null;
  /** `iat` in epoch seconds, when Google issued the token (null if absent). */
  issuedAt: number | null;
}

export interface VerifyGoogleOptions {
  jwks?: GoogleJwk[];
  fetchJwks?: () => Promise<GoogleJwk[]>;
  nowSeconds?: number;
}

let cachedJwks: JwksCache | null = null;

export function clearGoogleJwksCache(): void {
  cachedJwks = null;
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9\-_]+$/.test(input)) {
    throw new Error('Malformed base64url segment.');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 86400) : 3600;
}

async function fetchGoogleJwksFromNetwork(): Promise<{ keys: GoogleJwk[]; maxAgeSeconds: number }> {
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public keys (${res.status}).`);
  }
  const body = (await res.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('Google JWKS response contained no keys.');
  }
  return {
    keys: body.keys,
    maxAgeSeconds: parseMaxAgeSeconds(res.headers.get('Cache-Control')),
  };
}

async function getJwkForKid(
  kid: string,
  options?: VerifyGoogleOptions
): Promise<GoogleJwk | null> {
  if (options?.jwks) {
    return options.jwks.find((k) => k.kid === kid) ?? null;
  }

  if (options?.fetchJwks) {
    const keys = await options.fetchJwks();
    return keys.find((k) => k.kid === kid) ?? null;
  }

  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAtMs > now) {
    const hit = cachedJwks.keys.find((k) => k.kid === kid);
    if (hit) return hit;
  }

  // Either cache expired or Google rotated keys; fetch fresh JWKS once
  const fresh = await fetchGoogleJwksFromNetwork();
  cachedJwks = {
    keys: fresh.keys,
    expiresAtMs: now + fresh.maxAgeSeconds * 1000,
  };
  return fresh.keys.find((k) => k.kid === kid) ?? null;
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string,
  options?: VerifyGoogleOptions
): Promise<VerifiedGoogleClaims> {
  const trimmedToken = idToken.trim();
  const parts = trimmedToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Google ID token format.');
  }

  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(decoder.decode(base64UrlToBytes(headerB64))) as {
      alg?: string;
      kid?: string;
    };
    payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64))) as Record<string, unknown>;
  } catch {
    throw new Error('Could not decode Google ID token.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Google ID token algorithm or missing key ID.');
  }

  const jwk = await getJwkForKid(header.kid, options);
  if (!jwk) {
    throw new Error('Matching Google signing key not found.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signatureValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(sigB64),
    encoder.encode(`${headerB64}.${payloadB64}`)
  );

  if (!signatureValid) {
    throw new Error('Invalid Google ID token signature.');
  }

  const iss = payload.iss;
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    throw new Error('Invalid Google ID token issuer.');
  }

  if (payload.aud !== expectedClientId) {
    throw new Error('Google ID token audience does not match this app.');
  }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    throw new Error('Google ID token has expired.');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub) {
    throw new Error('Google ID token missing subject.');
  }

  const email = typeof payload.email === 'string' && payload.email.trim() ? payload.email.trim() : null;
  if (email && payload.email_verified !== true) {
    throw new Error('Google email address must be verified.');
  }

  const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
  const picture =
    typeof payload.picture === 'string' && payload.picture.trim().startsWith('https://')
      ? payload.picture.trim()
      : null;

  const issuedAt = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : null;

  return { sub, email, name, picture, issuedAt };
}
