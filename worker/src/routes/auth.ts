import { Hono, type Context } from 'hono';
import { generateId, hashPassword, signJwt, verifyPassword } from '../lib/crypto';
import { verifyGoogleIdToken, type VerifiedGoogleClaims } from '../lib/googleAuth';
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

/** Placeholder hash for accounts created through Google that have never set a PIN. */
const GOOGLE_ONLY_HASH = 'google_oauth_only';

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

/** A fresh Google sign-in (issued within this window) can reset a PIN without the old one. */
export const GOOGLE_REAUTH_MAX_AGE_SECONDS = 10 * 60;

const PIN_HASH_PREFIX = 'pbkdf2_sha256$';

function hasPin(passwordHash: string | null | undefined): boolean {
  return typeof passwordHash === 'string' && passwordHash.startsWith(PIN_HASH_PREFIX);
}

function readString(body: unknown, key: string): string {
  if (!body || typeof body !== 'object') return '';
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

type GoogleCheck =
  | { ok: true; claims: VerifiedGoogleClaims }
  | { ok: false; status: 400 | 401 | 503; error: string };

async function checkGoogleCredential(env: Env, credential: string): Promise<GoogleCheck> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return {
      ok: false,
      status: 503,
      error: 'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID on the Worker.',
    };
  }
  if (!credential) {
    return { ok: false, status: 400, error: 'Missing Google ID token credential.' };
  }
  try {
    return { ok: true, claims: await verifyGoogleIdToken(credential, clientId) };
  } catch (err) {
    return {
      ok: false,
      status: 401,
      error: err instanceof Error ? err.message : 'Google authentication failed.',
    };
  }
}

/**
 * Checks a signed-in user's current PIN for a sensitive change. Uses the same per-username
 * throttle as sign-in, so a stolen session can't be used to brute-force the PIN.
 */
async function checkCurrentPin(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  username: string,
  passwordHash: string,
  pin: string
): Promise<Response | null> {
  const now = Date.now();
  const attempt = await reserveLoginAttempt(c.env.DB, username, now);
  if (!attempt.allowed) return lockedOut(c, attempt.lockedUntil, now);

  if (!(await verifyPassword(pin, passwordHash))) {
    if (attempt.lockedUntil) return lockedOut(c, attempt.lockedUntil, now);
    const remaining = attemptsRemaining(attempt.failedCount);
    return c.json(
      {
        error: `That PIN/password is wrong. ${remaining} attempt${
          remaining === 1 ? '' : 's'
        } left before sign-in is locked.`,
        attemptsRemaining: remaining,
        failedAttempts: attempt.failedCount,
      },
      401
    );
  }

  await clearLoginAttempts(c.env.DB, username);
  return null;
}

/** An account is "empty" if it never joined or created anything, so it is safe to delete. */
async function isEmptyAccount(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT
         EXISTS (SELECT 1 FROM league_members WHERE user_id = ?1)
         OR EXISTS (SELECT 1 FROM leagues WHERE host_user_id = ?1)
         OR EXISTS (SELECT 1 FROM group_members WHERE user_id = ?1)
         OR EXISTS (SELECT 1 FROM groups WHERE created_by_user_id = ?1) AS used`
    )
    .bind(userId)
    .first<{ used: number }>();
  return !row?.used;
}

auth.post('/google', async (c) => {
  const body = await c.req.json().catch(() => null);
  const google = await checkGoogleCredential(c.env, readString(body, 'credential'));
  if (!google.ok) return c.json({ error: google.error }, google.status);
  const { claims } = google;

  // Optional: the username typed into the sign-in form. When present this is an account
  // recovery attempt, so Google must already be linked to *that* account and we never
  // create a new one.
  const requestedUsername = normalizeUsername(readString(body, 'username'));

  const existing = await c.env.DB.prepare(
    'SELECT id, username, display_name, avatar_hue, email, avatar_url FROM users WHERE google_sub = ?'
  )
    .bind(claims.sub)
    .first<UserRow>();

  if (existing) {
    if (requestedUsername && requestedUsername !== existing.username) {
      return c.json(
        {
          error: `This Google account is linked to @${existing.username}, not @${requestedUsername}. Clear the username field to sign in as @${existing.username}.`,
          code: 'GOOGLE_LINKED_ELSEWHERE',
        },
        403
      );
    }

    const nextAvatar = claims.picture ?? existing.avatar_url ?? null;
    const nextEmail = claims.email ?? existing.email ?? null;
    if (nextAvatar !== (existing.avatar_url ?? null) || nextEmail !== (existing.email ?? null)) {
      await c.env.DB.prepare('UPDATE users SET avatar_url = ?, email = ? WHERE id = ?')
        .bind(nextAvatar, nextEmail, existing.id)
        .run();
    }

    // Proving ownership through the linked Google account lifts any PIN lockout.
    await clearLoginAttempts(c.env.DB, existing.username);

    const token = await signJwt(
      { sub: existing.id, username: existing.username },
      getJwtSecret(c.env)
    );

    return c.json({
      token,
      recovered: Boolean(requestedUsername),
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

  if (requestedUsername) {
    // Knowing a username must never be enough to take an account over with any Google login.
    const target = await c.env.DB.prepare('SELECT id FROM users WHERE username = ?')
      .bind(requestedUsername)
      .first<{ id: string }>();
    if (target) {
      return c.json(
        {
          error: `This Google account isn't linked to @${requestedUsername}. Only a Google account linked from the profile menu (while signed in) can recover it.`,
          code: 'GOOGLE_NOT_LINKED',
        },
        403
      );
    }
    return c.json(
      {
        error: `No account is named @${requestedUsername}. Clear the username field to sign up with Google.`,
        code: 'USERNAME_NOT_FOUND',
      },
      404
    );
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
      GOOGLE_ONLY_HASH,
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
      recovered: false,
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

interface SecurityRow {
  username: string;
  password_hash: string;
  google_sub: string | null;
  email: string | null;
}

async function loadSecurityRow(db: D1Database, userId: string): Promise<SecurityRow | null> {
  return db
    .prepare('SELECT username, password_hash, google_sub, email FROM users WHERE id = ?')
    .bind(userId)
    .first<SecurityRow>();
}

function serializeSecurity(row: SecurityRow) {
  return {
    googleLinked: Boolean(row.google_sub),
    googleEmail: row.google_sub ? row.email ?? null : null,
    hasPin: hasPin(row.password_hash),
  };
}

auth.get('/me/security', requireAuth, async (c) => {
  const user = getAuthUser(c);
  const row = await loadSecurityRow(c.env.DB, user.id);
  if (!row) return c.json({ error: 'User account not found.' }, 404);
  return c.json({ security: serializeSecurity(row) });
});

/**
 * Link a Google account to the signed-in account. Needs the current PIN (when the account has
 * one) on top of the session, so a stolen session token can't plant an attacker's Google login.
 */
auth.post('/me/google', requireAuth, async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const row = await loadSecurityRow(c.env.DB, user.id);
  if (!row) return c.json({ error: 'User account not found.' }, 404);

  const google = await checkGoogleCredential(c.env, readString(body, 'credential'));
  if (!google.ok) return c.json({ error: google.error }, google.status);
  const { claims } = google;

  if (row.google_sub === claims.sub) {
    return c.json({ security: serializeSecurity(row) });
  }
  if (row.google_sub) {
    return c.json(
      { error: 'A different Google account is already linked to this account.', code: 'ALREADY_LINKED' },
      409
    );
  }

  if (hasPin(row.password_hash)) {
    const currentPin = readString(body, 'currentPin');
    if (!currentPin) {
      return c.json({ error: 'Enter your current PIN/password to link Google.' }, 400);
    }
    const pinFailure = await checkCurrentPin(c, row.username, row.password_hash, currentPin);
    if (pinFailure) return pinFailure;
  }

  const other = await c.env.DB.prepare(
    'SELECT id, username, password_hash FROM users WHERE google_sub = ?'
  )
    .bind(claims.sub)
    .first<{ id: string; username: string; password_hash: string }>();

  const statements: D1PreparedStatement[] = [];
  if (other) {
    // A Google-only account that never did anything (typically created by tapping Google
    // before linking existed) is folded away; anything with history is left alone.
    const disposable =
      other.password_hash === GOOGLE_ONLY_HASH && (await isEmptyAccount(c.env.DB, other.id));
    if (!disposable) {
      return c.json(
        {
          error: `That Google account already belongs to @${other.username}, which has its own leagues or a PIN. Sign in with a different Google account to link.`,
          code: 'GOOGLE_IN_USE',
        },
        409
      );
    }
    statements.push(
      c.env.DB.prepare('DELETE FROM users WHERE id = ? AND google_sub = ? AND password_hash = ?').bind(
        other.id,
        claims.sub,
        GOOGLE_ONLY_HASH
      )
    );
  }

  statements.push(
    c.env.DB.prepare(
      `UPDATE users SET google_sub = ?, email = ?, avatar_url = COALESCE(avatar_url, ?)
       WHERE id = ? AND google_sub IS NULL`
    ).bind(claims.sub, claims.email, claims.picture, user.id)
  );

  try {
    await c.env.DB.batch(statements);
  } catch {
    // Unique index on google_sub: someone else claimed this Google account in the meantime.
    return c.json({ error: 'That Google account is already linked to another account.' }, 409);
  }

  const updated = await loadSecurityRow(c.env.DB, user.id);
  if (!updated || updated.google_sub !== claims.sub) {
    return c.json({ error: 'Could not link Google. Please try again.' }, 409);
  }
  return c.json({ security: serializeSecurity(updated) });
});

/**
 * Set a new PIN. Proof required besides the session: the current PIN, or a Google sign-in for
 * the linked Google account issued in the last 10 minutes (the account recovery path).
 */
auth.put('/me/pin', requireAuth, async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const newPin = readString(body, 'newPin');
  if (newPin.length < 4 || newPin.length > 128) {
    return c.json({ error: 'PIN / password must be 4–128 characters.' }, 400);
  }

  const row = await loadSecurityRow(c.env.DB, user.id);
  if (!row) return c.json({ error: 'User account not found.' }, 404);

  const credential = readString(body, 'googleCredential');
  const currentPin = readString(body, 'currentPin');

  if (credential) {
    if (!row.google_sub) {
      return c.json({ error: 'Link Google to this account first.' }, 403);
    }
    const google = await checkGoogleCredential(c.env, credential);
    if (!google.ok) return c.json({ error: google.error }, google.status);
    if (google.claims.sub !== row.google_sub) {
      return c.json({ error: 'That Google account is not the one linked to this account.' }, 403);
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      google.claims.issuedAt === null ||
      nowSeconds - google.claims.issuedAt > GOOGLE_REAUTH_MAX_AGE_SECONDS
    ) {
      return c.json(
        { error: 'Your Google sign-in is too old. Continue with Google again, then retry.', code: 'REAUTH_REQUIRED' },
        403
      );
    }
  } else if (hasPin(row.password_hash)) {
    if (!currentPin) {
      return c.json({ error: 'Enter your current PIN/password, or verify with Google.' }, 400);
    }
    const pinFailure = await checkCurrentPin(c, row.username, row.password_hash, currentPin);
    if (pinFailure) return pinFailure;
  } else {
    return c.json({ error: 'Verify with Google to set a PIN.', code: 'REAUTH_REQUIRED' }, 403);
  }

  const passwordHash = await hashPassword(newPin);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, user.id),
    c.env.DB.prepare('DELETE FROM login_attempts WHERE username = ?').bind(row.username),
  ]);

  return c.json({ security: { ...serializeSecurity(row), hasPin: true } });
});

export default auth;
