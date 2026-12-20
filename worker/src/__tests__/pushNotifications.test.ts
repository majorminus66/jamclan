import { createECDH, createHmac, createDecipheriv, createVerify, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index';
import { dispatchNotifications } from '../lib/notifications';
import {
  encryptPushPayload,
  fromBase64Url,
  generateVapidKeys,
  isAcceptablePushEndpoint,
  toBase64Url,
} from '../lib/webPush';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, len: number): Buffer {
  const prk = createHmac('sha256', salt).update(ikm).digest();
  return createHmac('sha256', prk)
    .update(Buffer.concat([info, Buffer.from([1])]))
    .digest()
    .subarray(0, len);
}

/** Independent RFC 8291 receiver, mimicking what a browser does. */
function makeDevice(endpoint: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const p256dh = ecdh.getPublicKey();
  return {
    endpoint,
    keys: { p256dh: toBase64Url(p256dh), auth: toBase64Url(auth) },
    decrypt(body: Uint8Array): { title: string; body: string; url: string; tag: string } {
      const buf = Buffer.from(body);
      const salt = buf.subarray(0, 16);
      const idLen = buf[20];
      const asPublic = buf.subarray(21, 21 + idLen);
      const cipher = buf.subarray(21 + idLen);
      const secret = ecdh.computeSecret(asPublic);
      const ikm = hkdf(
        auth,
        secret,
        Buffer.concat([Buffer.from('WebPush: info\0'), p256dh, asPublic]),
        32
      );
      const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
      const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
      const d = createDecipheriv('aes-128-gcm', cek, nonce);
      d.setAuthTag(cipher.subarray(cipher.length - 16));
      const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
      expect(plain[plain.length - 1]).toBe(2);
      return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
    },
  };
}

describe('web push crypto', () => {
  it('encrypts so a standards-compliant receiver can decrypt', async () => {
    const device = makeDevice('https://push.example.com/abc');
    const body = await encryptPushPayload(
      device.keys,
      new TextEncoder().encode(JSON.stringify({ title: 'Hi ✓', body: 'b', url: '/', tag: 't' }))
    );
    expect(device.decrypt(body).title).toBe('Hi ✓');
  });

  it('only accepts safe https push endpoints', () => {
    expect(isAcceptablePushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/x',
      'https://localhost/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://internal/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'not a url',
    ]) {
      expect(isAcceptablePushEndpoint(bad)).toBe(false);
    }
  });
});

describe('push notification dispatch', () => {
  let app: ReturnType<typeof createApp>;
  let env: Env;
  let pushes: Array<{ endpoint: string; headers: Headers; body: Uint8Array }>;
  let pushStatus: number;
  const realFetch = globalThis.fetch;

  async function api(path: string, init: RequestInit = {}, token?: string) {
    const headers = new Headers(init.headers);
    if (init.body) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await app.fetch(new Request(`http://127.0.0.1:8787${path}`, { ...init, headers }), env);
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  }

  async function register(username: string) {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, displayName: username, password: 'secret1' }),
    });
    return { token: res.json.token as string, id: (res.json.user as { id: string }).id };
  }

  async function subscribe(token: string, device: ReturnType<typeof makeDevice>) {
    const res = await api(
      '/api/notifications/subscribe',
      { method: 'POST', body: JSON.stringify({ endpoint: device.endpoint, keys: device.keys }) },
      token
    );
    expect(res.status).toBe(201);
    // Pretend the device subscribed long ago so existing events qualify.
    await env.DB.prepare('UPDATE push_subscriptions SET created_at = ?')
      .bind('2000-01-01T00:00:00.000Z')
      .run();
  }

  beforeEach(async () => {
    app = createApp();
    const keys = await generateVapidKeys();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test',
      SPOTIFY_CLIENT_ID: 'x',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
    };
    pushes = [];
    pushStatus = 201;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      pushes.push({
        endpoint: String(input),
        headers: new Headers(init?.headers),
        body: init?.body as Uint8Array,
      });
      return new Response(null, { status: pushStatus });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  async function seedLeague(hostToken: string, memberToken: string) {
    const created = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Night Owls',
          songsPerRound: 1,
          pointsPerRound: 10,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          deadlineMode: 'steady',
          votingDurationHours: 72,
          rounds: [{ prompt: 'Rainy day songs' }, { prompt: 'Second' }],
        }),
      },
      hostToken
    );
    expect(created.status).toBe(201);
    const league = created.json.league as { id: string; inviteCode: string };
    await api(
      '/api/leagues/join',
      { method: 'POST', body: JSON.stringify({ inviteCode: league.inviteCode }) },
      memberToken
    );
    const round = await env.DB.prepare(
      'SELECT id FROM rounds WHERE league_id = ? ORDER BY round_number LIMIT 1'
    )
      .bind(league.id)
      .first<{ id: string }>();
    return { leagueId: league.id, roundId: round!.id };
  }

  it('sends encrypted, signed pushes once, honouring per-event toggles', async () => {
    const host = await register('maya');
    const leo = await register('leo');
    const { leagueId, roundId } = await seedLeague(host.token, leo.token);
    const device = makeDevice('https://push.example.com/leo-phone');
    await subscribe(leo.token, device);

    // Submissions are open → one push, VAPID-signed, decryptable.
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(1);
    const first = pushes[0];
    expect(first.endpoint).toBe(device.endpoint);
    const msg = device.decrypt(first.body);
    expect(msg.title).toMatch(/open for picks/);
    expect(msg.url).toBe(`/league/${leagueId}/round/${roundId}`);

    const auth = first.headers.get('Authorization')!;
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(auth)!;
    expect(k).toBe(env.VAPID_PUBLIC_KEY);
    const [h, c, sig] = jwt.split('.');
    const pub = Buffer.from(fromBase64Url(env.VAPID_PUBLIC_KEY!));
    const verifier = createVerify('SHA256').update(`${h}.${c}`);
    const pem = ecPublicKeyPem(pub);
    expect(verifier.verify({ key: pem, dsaEncoding: 'ieee-p1363' }, Buffer.from(fromBase64Url(sig)))).toBe(true);
    expect(JSON.parse(Buffer.from(fromBase64Url(c)).toString()).aud).toBe('https://push.example.com');

    // Deduped.
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(1);

    // Voting opens, but Leo muted "voting open" and kept the 1h reminder.
    const put = await api(
      '/api/notifications/settings',
      { method: 'PUT', body: JSON.stringify({ votingOpen: false }) },
      leo.token
    );
    expect(put.json.settings.votingOpen).toBe(false);
    expect(put.json.settings.voting1h).toBe(true);
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    await env.DB.prepare(
      `UPDATE rounds SET status = 'VOTING', voting_deadline = ?, updated_at = ? WHERE id = ?`
    )
      .bind(soon, new Date().toISOString(), roundId)
      .run();
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(2);
    expect(device.decrypt(pushes[1].body).title).toMatch(/closes in about an hour/);

    // 24h reminder is off the table once under an hour remains; no double-up.
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(2);

    // Round concludes.
    await env.DB.prepare(`UPDATE rounds SET status = 'RESULTS', updated_at = ? WHERE id = ?`)
      .bind(new Date().toISOString(), roundId)
      .run();
    await dispatchNotifications(env);
    expect(device.decrypt(pushes[2].body).title).toMatch(/results are in/);
  });

  it('skips voters who already voted and sends the 24h reminder otherwise', async () => {
    const host = await register('maya');
    const leo = await register('leo');
    const { roundId } = await seedLeague(host.token, leo.token);
    await subscribe(leo.token, makeDevice('https://push.example.com/a'));
    await api(
      '/api/notifications/settings',
      { method: 'PUT', body: JSON.stringify({ submissionsOpen: false, votingOpen: false }) },
      leo.token
    );
    const in12h = new Date(Date.now() + 12 * 3_600_000).toISOString();
    await env.DB.prepare(
      `UPDATE rounds SET status = 'VOTING', voting_deadline = ?, updated_at = ? WHERE id = ?`
    )
      .bind(in12h, new Date().toISOString(), roundId)
      .run();
    await env.DB.prepare(
      'INSERT INTO vote_receipts (round_id, voter_user_id, submitted_at) VALUES (?, ?, ?)'
    )
      .bind(roundId, leo.id, new Date().toISOString())
      .run();
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(0);

    await env.DB.prepare('DELETE FROM vote_receipts').run();
    await dispatchNotifications(env);
    expect(pushes).toHaveLength(1);
  });

  it('prunes gone devices and retries after transient failures', async () => {
    const host = await register('maya');
    const leo = await register('leo');
    await seedLeague(host.token, leo.token);
    await subscribe(leo.token, makeDevice('https://push.example.com/a'));

    pushStatus = 500;
    await dispatchNotifications(env);
    const logged = await env.DB.prepare('SELECT COUNT(*) AS n FROM notification_log').first<{ n: number }>();
    expect(logged!.n).toBe(0);

    pushStatus = 201;
    await dispatchNotifications(env);
    expect(pushes.length).toBeGreaterThan(1);

    await env.DB.prepare('DELETE FROM notification_log').run();
    pushStatus = 410;
    await dispatchNotifications(env);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>();
    expect(left!.n).toBe(0);
  });

  it('notifies other clan members when a clan league starts, but not the host', async () => {
    const host = await register('maya');
    const leo = await register('leo');
    const clan = await api(
      '/api/clans',
      { method: 'POST', body: JSON.stringify({ name: 'The Crew' }) },
      host.token
    );
    expect(clan.status).toBe(201);
    const code = clan.json.clan.inviteCode as string;
    await api('/api/join', { method: 'POST', body: JSON.stringify({ inviteCode: code }) }, leo.token);
    const hostDevice = makeDevice('https://push.example.com/host');
    const leoDevice = makeDevice('https://push.example.com/leo');
    await subscribe(host.token, hostDevice);
    await subscribe(leo.token, leoDevice);
    const league = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Crew League',
          clanId: clan.json.clan.id,
          songsPerRound: 1,
          pointsPerRound: 10,
          maxPointsPerSong: 5,
          downvotesPerRound: 0,
          deadlineMode: 'steady',
          rounds: [{ prompt: 'One' }],
        }),
      },
      host.token
    );
    expect(league.status).toBe(201);
    await env.DB.prepare('UPDATE push_subscriptions SET created_at = ?')
      .bind('2000-01-01T00:00:00.000Z')
      .run();
    await dispatchNotifications(env);
    const leoMsgs = pushes.filter((p) => p.endpoint === leoDevice.endpoint);
    const hostMsgs = pushes.filter((p) => p.endpoint === hostDevice.endpoint);
    expect(leoMsgs.map((p) => leoDevice.decrypt(p.body).title)).toEqual([
      'New league in The Crew',
    ]);
    // Host is a league member, so only the round-open push applies to them.
    expect(hostMsgs.map((p) => hostDevice.decrypt(p.body).title)).toEqual([
      'Round 1 is open for picks',
    ]);
  });

  it('validates subscribe input and requires server config', async () => {
    const leo = await register('leo');
    const bad = await api(
      '/api/notifications/subscribe',
      { method: 'POST', body: JSON.stringify({ endpoint: 'http://x.com/a', keys: {} }) },
      leo.token
    );
    expect(bad.status).toBe(400);
    const badKeys = await api(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        body: JSON.stringify({ endpoint: 'https://push.example.com/a', keys: { p256dh: 'AA', auth: 'AA' } }),
      },
      leo.token
    );
    expect(badKeys.status).toBe(400);
    expect((await api('/api/notifications/settings')).status).toBe(401);

    delete env.VAPID_PRIVATE_KEY;
    const unconfigured = await api(
      '/api/notifications/subscribe',
      { method: 'POST', body: '{}' },
      leo.token
    );
    expect(unconfigured.status).toBe(503);
    const state = await api('/api/notifications/settings', {}, leo.token);
    expect(state.json.pushConfigured).toBe(false);
  });
});

function ecPublicKeyPem(raw: Buffer): string {
  // SPKI prefix for an uncompressed P-256 point.
  const prefix = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');
  const der = Buffer.concat([prefix, raw]);
  return `-----BEGIN PUBLIC KEY-----\n${der.toString('base64')}\n-----END PUBLIC KEY-----`;
}
