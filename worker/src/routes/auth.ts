import { Hono, type Context } from 'hono';
import { generateId, hashPassword, signJwt, verifyPassword } from '../lib/crypto';
import { verifyGoogleIdToken } from '../lib/googleAuth';
import {
  attemptsRemaining,
  clearLoginAttempts,
  describeLockout,
  reserveLoginAttempt,
} from '../lib/loginLockout';
import { getAuthUser, getJwtSecret, requireAuth } from '../middleware/auth';
import type { AppVariables, Env, UserRow } from '../types';

const auth = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const AVATAR_HUES = [332, 272, 205, 192, 348, 252, 295, 222];

function pickAvatarHue(username: string): number {
  let sum = 0;
  for (let i = 0; i < username.length; i++) {
    sum = (sum * 31 + username.charCodeAt(i)) >>> 0;
  }
  return AVATAR_HUES[sum % AVATAR_HUES.length];
}

function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function sanitizeGoogleHandle(email: string | null, name: string | null): string {
  const candidate = (email?.split('@')[0] || name || 'player')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '')
    .slice(0, 18);
  return candidate.length >= 2 ? candidate : `jam${candidate || 'user'}`;
}

async function findAvailableUsername(db: D1Database, base: string): Promise<string> {
  const firstHit = await db.prepare('SELECT id FROM users WHERE username = ?').bind(base).first();
  if (!firstHit) return base;

  for (let i = 2; i <= 25; i++) {
    const candidate = `${base.slice(0, 20)}${i}`;
    const clash = await db.prepare('SELECT id FROM users WHERE username = ?').bind(candidate).first();
    if (!clash) return candidate;
  }
  return `${base.slice(0, 16)}_${generateId().slice(0, 6)}`;
}

const USERNAME_PATTERN = /^[a-z0-9_.-]{2,24}$/;

function lockedOut(c: Context, lockedUntil: number, now: number) {
  const retryAfterSeconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
  c.header('Retry-After', String(retryAfterSeconds));
  return c.json(
    {
      error: `Too many failed sign-in attempts. Try again in ${describeLockout(
        lockedUntil,
        now
      )}, or sign in with Google instead.`,
      lockedUntil: new Date(lockedUntil).toISOString(),
      attemptsRemaining: 0,
    },
    429
  );
}

auth.post('/google', async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return c.json(
      { error: 'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID on the Worker.' },
      503
    );
  }

  const body = await c.req.json().catch(() => null);
  const credential =
    body && typeof body === 'object' && typeof (body as Record<string, unknown>).credential === 'string'
      ? ((body as Record<string, unknown>).credential as string)
      : '';

  if (!credential) {
    return c.json({ error: 'Missing Google ID token credential.' }, 400);
  }

  let claims;
  try {
    claims = await verifyGoogleIdToken(credential, clientId);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Google authentication failed.' },
      401
    );
  }

  const existing = await c.env.DB.prepare(
    'SELECT id, username, display_name, avatar_hue, email, avatar_url FROM users WHERE google_sub = ?'
  )
    .bind(claims.sub)
    .first<UserRow>();

  if (existing) {
    const nextAvatar = claims.picture ?? existing.avatar_url ?? null;
    const nextEmail = claims.email ?? existing.email ?? null;
    if (nextAvatar !== (existing.avatar_url ?? null) || nextEmail !== (existing.email ?? null)) {
      await c.env.DB.prepare('UPDATE users SET avatar_url = ?, email = ? WHERE id = ?')
        .bind(nextAvatar, nextEmail, existing.id)
        .run();
    }

    const token = await signJwt(
      { sub: existing.id, username: existing.username },
      getJwtSecret(c.env)
    );

    return c.json({
      token,
      user: {
        id: existing.id,
        username: existing.username,
        displayName: existing.display_name,
        avatarHue: existing.avatar_hue,
        email: nextEmail,
        avatarUrl: nextAvatar,
      },
    });
  }

  const baseHandle = sanitizeGoogleHandle(claims.email, claims.name);
  const username = await findAvailableUsername(c.env.DB, baseHandle);
  const displayName = (claims.name || baseHandle).trim().slice(0, 40) || username;
  const id = generateId();
  const avatarHue = pickAvatarHue(username);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO users (
      id, username, display_name, password_hash, avatar_hue,
      google_sub, email, avatar_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      username,
      displayName,
      'google_oauth_only',
      avatarHue,
      claims.sub,
      claims.email,
      claims.picture,
      now
    )
    .run();

  const token = await signJwt({ sub: id, username }, getJwtSecret(c.env));

  return c.json(
    {
      token,
      user: {
        id,
        username,
        displayName,
        avatarHue,
        email: claims.email,
        avatarUrl: claims.picture,
      },
    },
    201
  );
});

auth.post('/register', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const username = normalizeUsername((body as Record<string, unknown>).username);
  const displayNameRaw = (body as Record<string, unknown>).displayName;
  const password = (body as Record<string, unknown>).password;

  if (!USERNAME_PATTERN.test(username)) {
    return c.json(
      { error: 'Username must be 2–24 characters using letters, numbers, ., _, or -.' },
      400
    );
  }

  const displayName =
    typeof displayNameRaw === 'string' && displayNameRaw.trim().length > 0
      ? displayNameRaw.trim().slice(0, 40)
      : username;

  if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
    return c.json({ error: 'PIN / password must be 4–128 characters.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE username = ?')
    .bind(username)
    .first<{ id: string }>();

  if (existing) {
    return c.json({ error: 'That username is already taken. Try logging in instead.' }, 409);
  }

  const id = generateId();
  const passwordHash = await hashPassword(password);
  const avatarHue = pickAvatarHue(username);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    'INSERT INTO users (id, username, display_name, password_hash, avatar_hue, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, username, displayName, passwordHash, avatarHue, now)
    .run();

  const token = await signJwt({ sub: id, username }, getJwtSecret(c.env));

  return c.json(
    {
      token,
      user: {
        id,
        username,
        displayName,
        avatarHue,
        email: null,
        avatarUrl: null,
      },
    },
    201
  );
});

auth.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const username = normalizeUsername((body as Record<string, unknown>).username);
  const password = (body as Record<string, unknown>).password;

  if (!username || typeof password !== 'string') {
    return c.json({ error: 'Username and PIN/password are required.' }, 400);
  }

  // No account can have a malformed username, so don't spend a lockout row on one.
  if (!USERNAME_PATTERN.test(username)) {
    return c.json({ error: 'Invalid username or PIN/password.' }, 401);
  }

  // Throttle per username (existing or not, so lockouts don't reveal which accounts exist).
  const now = Date.now();
  const attempt = await reserveLoginAttempt(c.env.DB, username, now);
  if (!attempt.allowed) {
    return lockedOut(c, attempt.lockedUntil, now);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, username, display_name, password_hash, avatar_hue, email, avatar_url FROM users WHERE username = ?'
  )
    .bind(username)
    .first<UserRow>();

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    if (attempt.lockedUntil) {
      return lockedOut(c, attempt.lockedUntil, now);
    }
    const remaining = attemptsRemaining(attempt.failedCount);
    return c.json(
      {
        error: `Invalid username or PIN/password. ${remaining} attempt${
          remaining === 1 ? '' : 's'
        } left before sign-in is locked.`,
        attemptsRemaining: remaining,
        failedAttempts: attempt.failedCount,
      },
      401
    );
  }

  await clearLoginAttempts(c.env.DB, username);

  const token = await signJwt({ sub: user.id, username: user.username }, getJwtSecret(c.env));

  return c.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      avatarHue: user.avatar_hue,
      email: user.email ?? null,
      avatarUrl: user.avatar_url ?? null,
    },
  });
});

auth.get('/me', requireAuth, (c) => {
  return c.json({ user: getAuthUser(c) });
});

auth.patch('/me', requireAuth, async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawDisplay = (body as Record<string, unknown>).displayName;
  const rawHue = (body as Record<string, unknown>).avatarHue;

  const displayName =
    typeof rawDisplay === 'string' && rawDisplay.trim().length > 0
      ? rawDisplay.trim().slice(0, 40)
      : user.displayName;

  const avatarHue =
    typeof rawHue === 'number' && Number.isFinite(rawHue)
      ? Math.max(0, Math.min(360, Math.round(rawHue)))
      : user.avatarHue;

  await c.env.DB.prepare('UPDATE users SET display_name = ?, avatar_hue = ? WHERE id = ?')
    .bind(displayName, avatarHue, user.id)
    .run();

  return c.json({
    user: {
      ...user,
      displayName,
      avatarHue,
    },
  });
});

export default auth;
