import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { syncAllDueRounds } from './lib/deadlines';
import { dispatchNotifications } from './lib/notifications';
import authRoutes from './routes/auth';
import clanRoutes from './routes/clans';
import inviteRoutes from './routes/invites';
import leagueRoutes from './routes/leagues';
import notificationRoutes from './routes/notifications';
import roundRoutes from './routes/rounds';
import spotifyRoutes from './routes/spotify';
import submissionRoutes from './routes/submissions';
import voteRoutes from './routes/votes';
import { isPushConfigured } from './lib/webPush';
import type { AppVariables, Env } from './types';

export function createApp() {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

  app.use('/api/*', async (c, next) => {
    const allowedRaw = c.env?.ALLOWED_ORIGINS ?? '';
    const allowedList = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const corsMiddleware = cors({
      origin: (origin) => {
        if (!origin) return '*';
        if (
          origin.startsWith('http://127.0.0.1:') ||
          origin.startsWith('http://localhost:') ||
          allowedList.includes(origin)
        ) {
          return origin;
        }
        return allowedList[0] ?? origin;
      },
      allowHeaders: ['Content-Type', 'Authorization'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 86400,
    });
    return corsMiddleware(c, next);
  });

  // API responses are per-user, live game state: never let browsers, proxies, or the
  // bfcache serve a stale copy (e.g. on F5 of a league/round page).
  app.use('/api/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    c.res.headers.set('Pragma', 'no-cache');
    c.res.headers.set('Expires', '0');
    const vary = c.res.headers.get('Vary');
    if (!vary || !/authorization/i.test(vary)) {
      c.res.headers.set('Vary', vary ? `${vary}, Authorization` : 'Authorization');
    }
  });

  // Game mutations (and the lazy deadline sync inside them) can create push-worthy events;
  // dispatch right after the response so players hear about them without waiting for cron.
  app.use('/api/*', async (c, next) => {
    await next();
    if (c.req.method === 'GET' || c.req.method === 'OPTIONS' || c.res.status >= 400) return;
    if (c.req.path.startsWith('/api/notifications')) return;
    try {
      c.executionCtx.waitUntil(dispatchNotifications(c.env).catch((e) => console.error(e)));
    } catch {
      // No ExecutionContext (unit tests): cron still covers it.
    }
  });

  app.get('/api/health', (c) => {
    const googleClientId = c.env?.GOOGLE_CLIENT_ID?.trim() || null;
    return c.json({
      ok: true,
      service: 'jamclan-api',
      spotifyClientId: c.env?.SPOTIFY_CLIENT_ID ?? null,
      spotifySearchConfigured: Boolean(c.env?.SPOTIFY_CLIENT_SECRET?.trim()),
      googleClientId,
      googleAuthConfigured: Boolean(googleClientId),
      pushConfigured: isPushConfigured(c.env ?? {}),
    });
  });

  app.route('/api/auth', authRoutes);
  app.route('/api/spotify', spotifyRoutes);
  app.route('/api/clans', clanRoutes);
  app.route('/api/leagues', leagueRoutes);
  app.route('/api/join', inviteRoutes);
  app.route('/api/notifications', notificationRoutes);
  app.route('/api', roundRoutes);
  app.route('/api/rounds', submissionRoutes);
  app.route('/api/rounds', voteRoutes);

  app.notFound((c) => c.json({ error: 'Endpoint not found.' }, 404));

  app.onError((err, c) => {
    console.error('Unhandled worker error:', err);
    return c.json({ error: err.message || 'Internal server error.' }, 500);
  });

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        await syncAllDueRounds(env.DB);
        await dispatchNotifications(env);
      })()
    );
  },
};
