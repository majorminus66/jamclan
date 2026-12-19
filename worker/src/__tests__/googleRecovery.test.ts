import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import { clearGoogleJwksCache, type GoogleJwk } from '../lib/googleAuth';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

const encoder = new TextEncoder();
const CLIENT_ID = 'recovery-test.apps.googleusercontent.com';
const KID = 'recovery-test-key';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('Google ↔ PIN account linking and recovery', () => {
  let keyPair: CryptoKeyPair;
  let publicJwk: GoogleJwk;
  let app: ReturnType<typeof createApp>;
  let env: Env;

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
    publicJwk = { ...exported, kid: KID, alg: 'RS256', use: 'sig' };
  });

  beforeEach(() => {
    clearGoogleJwksCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input) === 'https://www.googleapis.com/oauth2/v3/certs'
          ? new Response(JSON.stringify({ keys: [publicJwk] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response('Not Found', { status: 404 })
      )
    );
    app = createApp();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: 'test',
      GOOGLE_CLIENT_ID: CLIENT_ID,
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function googleToken(sub: string, opts: { iatOffset?: number } = {}): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const header = toBase64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KID })));
    const payload = toBase64Url(
      encoder.encode(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: CLIENT_ID,
          sub,
          email: `${sub}@gmail.com`,
          email_verified: true,
          name: `User ${sub}`,
          iat: now + (opts.iatOffset ?? 0),
          exp: now + 3600,
        })
      )
    );
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      keyPair.privateKey,
      encoder.encode(`${header}.${payload}`)
    );
    return `${header}.${payload}.${toBase64Url(new Uint8Array(sig))}`;
  }

  async function call(
    path: string,
    init: { method?: string; body?: unknown; token?: string } = {}
  ): Promise<{ status: number; json: Record<string, any> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    const res = await app.fetch(
      new Request(`http://127.0.0.1:8787${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      env
    );
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  }

  async function register(username: string, password = '1234') {
    const res = await call('/api/auth/register', {
      body: { username, displayName: username, password },
    });
    expect(res.status).toBe(201);
    return res.json as { token: string; user: { id: string; username: string } };
  }

  async function userCount(): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    return row?.n ?? 0;
  }

  it('refuses recovery with a Google account that is not linked, without creating an account', async () => {
    await register('maya');
    const before = await userCount();

    const attacker = await call('/api/auth/google', {
      body: { credential: await googleToken('attacker'), username: 'maya' },
    });
    expect(attacker.status).toBe(403);
    expect(attacker.json.code).toBe('GOOGLE_NOT_LINKED');
    expect(attacker.json.token).toBeUndefined();

    const missing = await call('/api/auth/google', {
      body: { credential: await googleToken('attacker'), username: 'nobody' },
    });
    expect(missing.status).toBe(404);
    expect(await userCount()).toBe(before);
  });

  it('links Google with the current PIN, then recovers a locked account and resets the PIN', async () => {
    const maya = await register('maya', '1234');

    const security = await call('/api/auth/me/security', { token: maya.token });
    expect(security.json.security).toEqual({ googleLinked: false, googleEmail: null, hasPin: true });

    // Linking needs the current PIN on top of the session.
    const noPin = await call('/api/auth/me/google', {
      token: maya.token,
      body: { credential: await googleToken('maya-g') },
    });
    expect(noPin.status).toBe(400);
    const wrongPin = await call('/api/auth/me/google', {
      token: maya.token,
      body: { credential: await googleToken('maya-g'), currentPin: '9999' },
    });
    expect(wrongPin.status).toBe(401);
    const linked = await call('/api/auth/me/google', {
      token: maya.token,
      body: { credential: await googleToken('maya-g'), currentPin: '1234' },
    });
    expect(linked.status).toBe(200);
    expect(linked.json.security.googleLinked).toBe(true);
    expect(linked.json.security.googleEmail).toBe('maya-g@gmail.com');

    // Forget the PIN until the username is locked out.
    let last = { status: 0, json: {} as Record<string, any> };
    for (let i = 0; i < 5; i++) {
      last = await call('/api/auth/login', { body: { username: 'maya', password: '0000' } });
    }
    expect(last.status).toBe(429);

    // Another user's Google can't be used for maya even though it is linked elsewhere.
    const ben = await register('ben');
    await call('/api/auth/me/google', {
      token: ben.token,
      body: { credential: await googleToken('ben-g'), currentPin: '1234' },
    });
    const crossed = await call('/api/auth/google', {
      body: { credential: await googleToken('ben-g'), username: 'maya' },
    });
    expect(crossed.status).toBe(403);
    expect(crossed.json.code).toBe('GOOGLE_LINKED_ELSEWHERE');

    // Recover: username + the linked Google account.
    const recoveryCredential = await googleToken('maya-g');
    const recovered = await call('/api/auth/google', {
      body: { credential: recoveryCredential, username: 'MAYA ' },
    });
    expect(recovered.status).toBe(200);
    expect(recovered.json.recovered).toBe(true);
    expect(recovered.json.user.id).toBe(maya.user.id);

    // A fresh Google sign-in resets the PIN without the old one, and lifts the lockout.
    const reset = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: recovered.json.token,
      body: { newPin: '4321', googleCredential: recoveryCredential },
    });
    expect(reset.status).toBe(200);
    expect(reset.json.security.hasPin).toBe(true);

    expect((await call('/api/auth/login', { body: { username: 'maya', password: '1234' } })).status).toBe(401);
    expect((await call('/api/auth/login', { body: { username: 'maya', password: '4321' } })).status).toBe(200);
  });

  it('requires real proof to change a PIN, not just a session', async () => {
    const maya = await register('maya', '1234');
    await call('/api/auth/me/google', {
      token: maya.token,
      body: { credential: await googleToken('maya-g'), currentPin: '1234' },
    });

    const bare = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: maya.token,
      body: { newPin: '5555' },
    });
    expect(bare.status).toBe(400);

    const otherGoogle = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: maya.token,
      body: { newPin: '5555', googleCredential: await googleToken('someone-else') },
    });
    expect(otherGoogle.status).toBe(403);

    const stale = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: maya.token,
      body: { newPin: '5555', googleCredential: await googleToken('maya-g', { iatOffset: -11 * 60 }) },
    });
    expect(stale.status).toBe(403);
    expect(stale.json.code).toBe('REAUTH_REQUIRED');

    const wrongPin = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: maya.token,
      body: { newPin: '5555', currentPin: '0000' },
    });
    expect(wrongPin.status).toBe(401);

    const withPin = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: maya.token,
      body: { newPin: '5555', currentPin: '1234' },
    });
    expect(withPin.status).toBe(200);
    expect((await call('/api/auth/login', { body: { username: 'maya', password: '5555' } })).status).toBe(200);
  });

  it('lets a Google-only account add a PIN after a fresh Google sign-in', async () => {
    const credential = await googleToken('gonly');
    const created = await call('/api/auth/google', { body: { credential } });
    expect(created.status).toBe(201);

    const before = await call('/api/auth/me/security', { token: created.json.token });
    expect(before.json.security).toMatchObject({ googleLinked: true, hasPin: false });

    const set = await call('/api/auth/me/pin', {
      method: 'PUT',
      token: created.json.token,
      body: { newPin: '2468', googleCredential: credential },
    });
    expect(set.status).toBe(200);

    const login = await call('/api/auth/login', {
      body: { username: created.json.user.username, password: '2468' },
    });
    expect(login.status).toBe(200);
    expect(login.json.user.id).toBe(created.json.user.id);
  });

  it('folds away an unused Google-only duplicate when linking, but never one with history', async () => {
    // The old behaviour: tapping Google from a PIN account created a separate, empty account.
    const dup = await call('/api/auth/google', { body: { credential: await googleToken('dup-g') } });
    expect(dup.status).toBe(201);

    const maya = await register('maya');
    const linked = await call('/api/auth/me/google', {
      token: maya.token,
      body: { credential: await googleToken('dup-g'), currentPin: '1234' },
    });
    expect(linked.status).toBe(200);
    const gone = await env.DB.prepare('SELECT id FROM users WHERE id = ?')
      .bind(dup.json.user.id)
      .first();
    expect(gone).toBeNull();

    const signIn = await call('/api/auth/google', { body: { credential: await googleToken('dup-g') } });
    expect(signIn.json.user.id).toBe(maya.user.id);

    // A Google-only account that has created a clan is kept and blocks the link.
    const busy = await call('/api/auth/google', { body: { credential: await googleToken('busy-g') } });
    const clan = await call('/api/clans', { token: busy.json.token, body: { name: 'Busy Clan' } });
    expect(clan.status).toBeLessThan(300);

    const ben = await register('ben');
    const blocked = await call('/api/auth/me/google', {
      token: ben.token,
      body: { credential: await googleToken('busy-g'), currentPin: '1234' },
    });
    expect(blocked.status).toBe(409);
    expect(blocked.json.code).toBe('GOOGLE_IN_USE');
    expect(
      await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(busy.json.user.id).first()
    ).not.toBeNull();
  });
});
