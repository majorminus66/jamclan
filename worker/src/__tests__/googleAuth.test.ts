import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import {
  clearGoogleJwksCache,
  type GoogleJwk,
  verifyGoogleIdToken,
} from '../lib/googleAuth';
import type { Env } from '../types';
import { createSqliteD1 } from './api.test';

const encoder = new TextEncoder();
const TEST_CLIENT_ID = '1234567890-testclient.apps.googleusercontent.com';
const TEST_KID = 'test-google-key-1';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signTestIdToken(
  privateKey: CryptoKey,
  claims: Record<string, unknown>,
  headerOverrides: Record<string, unknown> = {}
): Promise<string> {
  const header = { alg: 'RS256', typ: 'JWT', kid: TEST_KID, ...headerOverrides };
  const headerB64 = toBase64Url(encoder.encode(JSON.stringify(header)));
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    encoder.encode(`${headerB64}.${payloadB64}`)
  );
  return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

describe('Google ID token verification & /api/auth/google', () => {
  let keyPair: CryptoKeyPair;
  let publicJwk: GoogleJwk;

  beforeAll(async () => {
    keyPair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
    const exported = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as GoogleJwk;
    publicJwk = { ...exported, kid: TEST_KID, alg: 'RS256', use: 'sig' };
  });

  beforeEach(() => {
    clearGoogleJwksCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('verifies a valid RS256 Google ID token', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signTestIdToken(keyPair.privateKey, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-123',
      email: 'maya@example.com',
      email_verified: true,
      name: 'Maya Lin',
      picture: 'https://lh3.googleusercontent.com/a/avatar123',
      exp: now + 3600,
    });

    const claims = await verifyGoogleIdToken(token, TEST_CLIENT_ID, {
      jwks: [publicJwk],
      nowSeconds: now,
    });

    expect(claims.sub).toBe('google-sub-123');
    expect(claims.email).toBe('maya@example.com');
    expect(claims.name).toBe('Maya Lin');
    expect(claims.picture).toBe('https://lh3.googleusercontent.com/a/avatar123');
  });

  it('rejects expired, wrong-audience, wrong-issuer, unverified-email, and tampered tokens', async () => {
    const now = Math.floor(Date.now() / 1000);
    const baseClaims = {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-123',
      email: 'maya@example.com',
      email_verified: true,
      exp: now + 3600,
    };

    const expired = await signTestIdToken(keyPair.privateKey, { ...baseClaims, exp: now - 10 });
    await expect(
      verifyGoogleIdToken(expired, TEST_CLIENT_ID, { jwks: [publicJwk], nowSeconds: now })
    ).rejects.toThrow(/expired/i);

    const wrongAud = await signTestIdToken(keyPair.privateKey, { ...baseClaims, aud: 'wrong-client' });
    await expect(
      verifyGoogleIdToken(wrongAud, TEST_CLIENT_ID, { jwks: [publicJwk], nowSeconds: now })
    ).rejects.toThrow(/audience/i);

    const wrongIss = await signTestIdToken(keyPair.privateKey, { ...baseClaims, iss: 'https://evil.example' });
    await expect(
      verifyGoogleIdToken(wrongIss, TEST_CLIENT_ID, { jwks: [publicJwk], nowSeconds: now })
    ).rejects.toThrow(/issuer/i);

    const unverifiedEmail = await signTestIdToken(keyPair.privateKey, {
      ...baseClaims,
      email_verified: false,
    });
    await expect(
      verifyGoogleIdToken(unverifiedEmail, TEST_CLIENT_ID, { jwks: [publicJwk], nowSeconds: now })
    ).rejects.toThrow(/verified/i);

    const valid = await signTestIdToken(keyPair.privateKey, baseClaims);
    const parts = valid.split('.');
    const tamperedPayload = toBase64Url(
      encoder.encode(JSON.stringify({ ...baseClaims, sub: 'attacker' }))
    );
    await expect(
      verifyGoogleIdToken(`${parts[0]}.${tamperedPayload}.${parts[2]}`, TEST_CLIENT_ID, {
        jwks: [publicJwk],
        nowSeconds: now,
      })
    ).rejects.toThrow(/signature/i);
  });

  it('creates and reuses Google users via POST /api/auth/google and blocks password login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
          return new Response(JSON.stringify({ keys: [publicJwk] }), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=3600',
            },
          });
        }
        return new Response('Not Found', { status: 404 });
      })
    );

    const app = createApp();
    const env: Env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };

    const now = Math.floor(Date.now() / 1000);
    const idToken1 = await signTestIdToken(keyPair.privateKey, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'sub-user-1',
      email: 'alex.rivera@gmail.com',
      email_verified: true,
      name: 'Alex Rivera',
      picture: 'https://lh3.googleusercontent.com/a/alex-v1',
      exp: now + 3600,
    });

    const firstRes = await app.fetch(
      new Request('http://127.0.0.1:8787/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: idToken1 }),
      }),
      env
    );
    expect(firstRes.status).toBe(201);
    const firstJson = (await firstRes.json()) as {
      token: string;
      user: { id: string; username: string; displayName: string; avatarUrl: string; email: string };
    };
    expect(firstJson.user.displayName).toBe('Alex Rivera');
    expect(firstJson.user.username).toBe('alex.rivera');
    expect(firstJson.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/alex-v1');
    expect(firstJson.user.email).toBe('alex.rivera@gmail.com');

    // Verify returned JamClan JWT works on /api/auth/me
    const meRes = await app.fetch(
      new Request('http://127.0.0.1:8787/api/auth/me', {
        headers: { Authorization: `Bearer ${firstJson.token}` },
      }),
      env
    );
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as { user: { id: string; avatarUrl: string } };
    expect(meJson.user.id).toBe(firstJson.user.id);
    expect(meJson.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/alex-v1');

    // Second Google sign-in updates avatar and reuses the same user row
    const idToken2 = await signTestIdToken(keyPair.privateKey, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'sub-user-1',
      email: 'alex.rivera@gmail.com',
      email_verified: true,
      name: 'Alex Rivera',
      picture: 'https://lh3.googleusercontent.com/a/alex-v2',
      exp: now + 3600,
    });

    const secondRes = await app.fetch(
      new Request('http://127.0.0.1:8787/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: idToken2 }),
      }),
      env
    );
    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as {
      user: { id: string; avatarUrl: string };
    };
    expect(secondJson.user.id).toBe(firstJson.user.id);
    expect(secondJson.user.avatarUrl).toBe('https://lh3.googleusercontent.com/a/alex-v2');

    // Password login on Google-only account must be rejected
    const pwRes = await app.fetch(
      new Request('http://127.0.0.1:8787/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: firstJson.user.username, password: 'google_oauth_only' }),
      }),
      env
    );
    expect(pwRes.status).toBe(401);
  });
});
