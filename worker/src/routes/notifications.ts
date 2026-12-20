import { Hono } from 'hono';
import {
  NOTIFICATION_KINDS,
  loadSettings,
  saveSettings,
  sendToUser,
  type NotificationKind,
  type NotificationSettings,
} from '../lib/notifications';
import { fromBase64Url, isAcceptablePushEndpoint, isPushConfigured } from '../lib/webPush';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type { AppVariables, Env } from '../types';

const notifications = new Hono<{ Bindings: Env; Variables: AppVariables }>();

notifications.use('*', requireAuth);

const MAX_DEVICES_PER_USER = 10;

const CAMEL_KEYS: Record<NotificationKind, string> = {
  clan_league_started: 'clanLeagueStarted',
  submissions_open: 'submissionsOpen',
  voting_open: 'votingOpen',
  voting_24h: 'voting24h',
  voting_1h: 'voting1h',
  round_concluded: 'roundConcluded',
  league_concluded: 'leagueConcluded',
};

function serializeSettings(settings: NotificationSettings): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const kind of NOTIFICATION_KINDS) out[CAMEL_KEYS[kind]] = settings[kind];
  return out;
}

async function countDevices(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?')
    .bind(userId)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

async function statePayload(c: { env: Env }, userId: string) {
  return {
    settings: serializeSettings(await loadSettings(c.env.DB, userId)),
    pushConfigured: isPushConfigured(c.env),
    vapidPublicKey: c.env.VAPID_PUBLIC_KEY?.trim() || null,
    deviceCount: await countDevices(c.env.DB, userId),
  };
}

notifications.get('/settings', async (c) => {
  const user = getAuthUser(c);
  return c.json(await statePayload(c, user.id));
});

notifications.put('/settings', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }
  const patch: Partial<NotificationSettings> = {};
  for (const kind of NOTIFICATION_KINDS) {
    const value = (body as Record<string, unknown>)[CAMEL_KEYS[kind]];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      return c.json({ error: `"${CAMEL_KEYS[kind]}" must be true or false.` }, 400);
    }
    patch[kind] = value;
  }
  await saveSettings(c.env.DB, user.id, patch);
  return c.json(await statePayload(c, user.id));
});

notifications.post('/subscribe', async (c) => {
  const user = getAuthUser(c);
  if (!isPushConfigured(c.env)) {
    return c.json({ error: 'Push notifications are not set up on the server yet.' }, 503);
  }
  const body = (await c.req.json().catch(() => null)) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  } | null;
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh : '';
  const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth : '';

  if (!isAcceptablePushEndpoint(endpoint)) {
    return c.json({ error: 'Invalid push endpoint.' }, 400);
  }
  try {
    if (fromBase64Url(p256dh).length !== 65 || fromBase64Url(auth).length !== 16) {
      throw new Error('bad key length');
    }
  } catch {
    return c.json({ error: 'Invalid push keys.' }, 400);
  }

  const nowIso = new Date().toISOString();
  // Re-subscribing an existing endpoint keeps its original created_at (the "since" cutoff).
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         created_at = CASE WHEN push_subscriptions.user_id = excluded.user_id
           THEN push_subscriptions.created_at ELSE excluded.created_at END`
    ).bind(endpoint, user.id, p256dh, auth, nowIso),
    c.env.DB.prepare(
      `DELETE FROM push_subscriptions
       WHERE user_id = ? AND endpoint NOT IN (
         SELECT endpoint FROM push_subscriptions WHERE user_id = ?
         ORDER BY created_at DESC LIMIT ${MAX_DEVICES_PER_USER}
       )`
    ).bind(user.id, user.id),
  ]);
  return c.json(await statePayload(c, user.id), 201);
});

notifications.post('/unsubscribe', async (c) => {
  const user = getAuthUser(c);
  const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!endpoint) return c.json({ error: 'An endpoint is required.' }, 400);
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
    .bind(endpoint, user.id)
    .run();
  return c.json(await statePayload(c, user.id));
});

notifications.post('/test', async (c) => {
  const user = getAuthUser(c);
  if (!isPushConfigured(c.env)) {
    return c.json({ error: 'Push notifications are not set up on the server yet.' }, 503);
  }
  const result = await sendToUser(c.env, user.id, {
    title: 'JamClan notifications are on',
    body: 'Nice. You will get alerts for the events you picked.',
    url: '/',
    tag: 'test',
  });
  if (result.sent === 0) {
    return c.json({ error: 'No registered device accepted the test notification.' }, 502);
  }
  return c.json({ sent: result.sent });
});

export default notifications;
