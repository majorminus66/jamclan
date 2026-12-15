import { Hono } from 'hono';
import { normalizeInviteCode } from '../lib/inviteCodes';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type { AppVariables, ClanRow, Env, LeagueRow } from '../types';
import { serializeClan } from './clans';
import { serializeLeague } from './leagues';

const invites = new Hono<{ Bindings: Env; Variables: AppVariables }>();

invites.use('*', requireAuth);

async function joinLeagueRow(db: D1Database, league: LeagueRow, userId: string) {
  const existing = await db
    .prepare('SELECT role FROM league_members WHERE league_id = ? AND user_id = ?')
    .bind(league.id, userId)
    .first<{ role: string }>();

  if (existing) {
    return {
      type: 'league' as const,
      league: serializeLeague(league, existing.role),
      alreadyMember: true,
    };
  }

  await db
    .prepare('INSERT INTO league_members (league_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
    .bind(league.id, userId, 'member', new Date().toISOString())
    .run();

  return {
    type: 'league' as const,
    league: serializeLeague(league, 'member'),
    alreadyMember: false,
  };
}

async function joinClanRow(db: D1Database, clan: ClanRow, userId: string) {
  const existing = await db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .bind(clan.id, userId)
    .first<{ role: string }>();

  if (existing) {
    return {
      type: 'clan' as const,
      clan: serializeClan(clan, existing.role),
      alreadyMember: true,
    };
  }

  await db
    .prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
    .bind(clan.id, userId, 'member', new Date().toISOString())
    .run();

  return {
    type: 'clan' as const,
    clan: serializeClan(clan, 'member'),
    alreadyMember: false,
  };
}

invites.post('/', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const input = body as Record<string, unknown>;
  const inviteCode = normalizeInviteCode(input.inviteCode);
  if (!inviteCode) {
    return c.json({ error: 'Enter an invite code to join.' }, 400);
  }

  const preferredType = input.preferredType === 'clan' ? 'clan' : 'league';

  const [league, clan] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM leagues WHERE invite_code = ?')
      .bind(inviteCode)
      .first<LeagueRow>(),
    c.env.DB.prepare('SELECT * FROM groups WHERE invite_code = ?')
      .bind(inviteCode)
      .first<ClanRow>(),
  ]);

  if (preferredType === 'clan') {
    if (clan) {
      return c.json(await joinClanRow(c.env.DB, clan, user.id));
    }
    if (league) {
      return c.json(await joinLeagueRow(c.env.DB, league, user.id));
    }
  } else {
    if (league) {
      return c.json(await joinLeagueRow(c.env.DB, league, user.id));
    }
    if (clan) {
      return c.json(await joinClanRow(c.env.DB, clan, user.id));
    }
  }

  return c.json({ error: 'No league or clan matched that invite code.' }, 404);
});

export default invites;
