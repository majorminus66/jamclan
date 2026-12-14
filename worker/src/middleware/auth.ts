import type { Context, MiddlewareHandler } from 'hono';
import { verifyJwt } from '../lib/crypto';
import type { AppVariables, Env, UserRow } from '../types';

const DEV_FALLBACK_JWT_SECRET = 'jamclan-local-dev-secret-change-in-production';

export function getJwtSecret(env: Env): string {
  return env.JWT_SECRET?.trim() || DEV_FALLBACK_JWT_SECRET;
}

export const requireAuth: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (
  c,
  next
) => {
  const header = c.req.header('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    return c.json({ error: 'Authentication required.' }, 401);
  }

  const payload = await verifyJwt(match[1].trim(), getJwtSecret(c.env));
  if (!payload) {
    return c.json({ error: 'Session expired or invalid. Please sign in again.' }, 401);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, username, display_name, avatar_hue, avatar_url, email FROM users WHERE id = ?'
  )
    .bind(payload.sub)
    .first<Pick<UserRow, 'id' | 'username' | 'display_name' | 'avatar_hue' | 'avatar_url' | 'email'>>();

  if (!user) {
    return c.json({ error: 'User account not found.' }, 401);
  }

  c.set('user', {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    avatarHue: user.avatar_hue,
    email: user.email ?? null,
    avatarUrl: user.avatar_url ?? null,
  });

  await next();
};

export function getAuthUser(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  return c.get('user');
}
