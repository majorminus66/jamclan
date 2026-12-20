import { isPushConfigured, sendWebPush, type PushPayload } from './webPush';
import type { Env } from '../types';

export const NOTIFICATION_KINDS = [
  'clan_league_started',
  'submissions_open',
  'voting_open',
  'voting_24h',
  'voting_1h',
  'round_concluded',
  'league_concluded',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type NotificationSettings = Record<NotificationKind, boolean>;

/** Ignore events older than this, so a long cron outage or a late opt-in never floods devices. */
const MAX_EVENT_AGE_MS = 48 * 3_600_000;
const MAX_PER_RUN = 500;
const HOUR_MS = 3_600_000;

const SETTINGS_COLUMN: Record<NotificationKind, string> = {
  clan_league_started: 'clan_league_started',
  submissions_open: 'submissions_open',
  voting_open: 'voting_open',
  voting_24h: 'voting_24h',
  voting_1h: 'voting_1h',
  round_concluded: 'round_concluded',
  league_concluded: 'league_concluded',
};

export const DEFAULT_SETTINGS: NotificationSettings = {
  clan_league_started: true,
  submissions_open: true,
  voting_open: true,
  voting_24h: true,
  voting_1h: true,
  round_concluded: true,
  league_concluded: true,
};

export async function loadSettings(db: D1Database, userId: string): Promise<NotificationSettings> {
  const row = await db
    .prepare('SELECT * FROM notification_settings WHERE user_id = ?')
    .bind(userId)
    .first<Record<string, number | string>>();
  const out = { ...DEFAULT_SETTINGS };
  if (!row) return out;
  for (const kind of NOTIFICATION_KINDS) {
    out[kind] = Number(row[SETTINGS_COLUMN[kind]]) !== 0;
  }
  return out;
}

export async function saveSettings(
  db: D1Database,
  userId: string,
  patch: Partial<NotificationSettings>
): Promise<NotificationSettings> {
  const next = { ...(await loadSettings(db, userId)), ...patch };
  const cols = NOTIFICATION_KINDS.map((k) => SETTINGS_COLUMN[k]);
  await db
    .prepare(
      `INSERT INTO notification_settings (user_id, ${cols.join(', ')}, updated_at)
       VALUES (?, ${cols.map(() => '?').join(', ')}, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         ${cols.map((c) => `${c} = excluded.${c}`).join(', ')},
         updated_at = excluded.updated_at`
    )
    .bind(userId, ...NOTIFICATION_KINDS.map((k) => (next[k] ? 1 : 0)), new Date().toISOString())
    .run();
  return next;
}

interface Candidate {
  user_id: string;
  ref_key: string;
  league_id: string;
  league_name: string;
  round_id: string | null;
  round_number: number | null;
  prompt: string | null;
  clan_name: string | null;
}

const SELECT_COLS = `
  s.user_id AS user_id, l.id AS league_id, l.name AS league_name,
  r.id AS round_id, r.round_number AS round_number, r.prompt AS prompt, g.name AS clan_name`;

const LEAGUE_COLS = `
  s.user_id AS user_id, l.id AS league_id, l.name AS league_name,
  NULL AS round_id, NULL AS round_number, NULL AS prompt, g.name AS clan_name`;

// Only users who have at least one push device are considered; `since` is when their first
// device subscribed, so enabling push never replays older events.
const SUBS_CTE = `WITH subs AS (
  SELECT user_id, MIN(created_at) AS since FROM push_subscriptions GROUP BY user_id
)`;

function enabled(kind: NotificationKind): string {
  return `COALESCE((SELECT ns.${SETTINGS_COLUMN[kind]} FROM notification_settings ns WHERE ns.user_id = s.user_id), 1) = 1`;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

async function query(db: D1Database, sql: string, ...binds: unknown[]): Promise<Candidate[]> {
  const res = await db.prepare(sql).bind(...binds).all<Candidate>();
  return res.results ?? [];
}

/** Finds every (user, event) that should be pushed now, honouring each user's toggles. */
async function collectCandidates(
  db: D1Database,
  now: Date
): Promise<Array<{ kind: NotificationKind; row: Candidate }>> {
  const nowIso = now.toISOString();
  const cutoff = new Date(now.getTime() - MAX_EVENT_AGE_MS).toISOString();
  const in24h = new Date(now.getTime() + 24 * HOUR_MS).toISOString();
  const in1h = new Date(now.getTime() + HOUR_MS).toISOString();
  const out: Array<{ kind: NotificationKind; row: Candidate }> = [];
  const add = (kind: NotificationKind, rows: Candidate[]) => {
    for (const row of rows) out.push({ kind, row });
  };

  // Round/league events use updated_at/completed_at as the event time. It can only drift later
  // than the true event, and notification_log dedupes, so worst case is a skipped-late push.
  const roundJoin = `FROM rounds r
    JOIN leagues l ON l.id = r.league_id
    JOIN league_members lm ON lm.league_id = l.id
    JOIN subs s ON s.user_id = lm.user_id
    LEFT JOIN groups g ON g.id = l.group_id`;
  const notLogged = (kind: NotificationKind, ref: string) =>
    `AND NOT EXISTS (SELECT 1 FROM notification_log n WHERE n.user_id = s.user_id AND n.kind = '${kind}' AND n.ref_key = ${ref})`;

  add(
    'clan_league_started',
    await query(
        db,
        `${SUBS_CTE}
         SELECT ${LEAGUE_COLS}, l.id AS ref_key
         FROM leagues l
         JOIN groups g ON g.id = l.group_id
         JOIN group_members gm ON gm.group_id = g.id
         JOIN subs s ON s.user_id = gm.user_id
         WHERE gm.user_id != l.host_user_id
           AND l.created_at >= ? AND l.created_at >= s.since
           AND ${enabled('clan_league_started')}
           ${notLogged('clan_league_started', 'l.id')}
         LIMIT ${MAX_PER_RUN}`,
        cutoff
    )
  );

  add(
    'submissions_open',
    await query(
      db,
      `${SUBS_CTE}
       SELECT ${SELECT_COLS}, r.id AS ref_key ${roundJoin}
       WHERE r.status = 'SUBMITTING' AND r.updated_at >= ? AND r.updated_at >= s.since
         AND ${enabled('submissions_open')}
         AND NOT EXISTS (SELECT 1 FROM submissions sb WHERE sb.round_id = r.id AND sb.user_id = s.user_id)
         -- A clan league's first round opens at creation: members who get the "new league"
         -- push don't also need a second ping seconds later.
         AND NOT (
           r.round_number = 1 AND g.id IS NOT NULL AND s.user_id != l.host_user_id
           AND ABS(julianday(r.updated_at) - julianday(l.created_at)) < 0.01
           AND ${enabled('clan_league_started')}
           AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = s.user_id)
         )
         ${notLogged('submissions_open', 'r.id')}
       LIMIT ${MAX_PER_RUN}`,
      cutoff
    )
  );

  add(
    'voting_open',
    await query(
      db,
      `${SUBS_CTE}
       SELECT ${SELECT_COLS}, r.id AS ref_key ${roundJoin}
       WHERE r.status = 'VOTING' AND r.updated_at >= ? AND r.updated_at >= s.since
         AND ${enabled('voting_open')}
         AND NOT EXISTS (SELECT 1 FROM vote_receipts vr WHERE vr.round_id = r.id AND vr.voter_user_id = s.user_id)
         ${notLogged('voting_open', 'r.id')}
       LIMIT ${MAX_PER_RUN}`,
      cutoff
    )
  );

  // Deadline reminders go only to members who haven't voted yet. The 24h reminder is skipped
  // when the whole voting window is 24h or shorter (it would just duplicate "voting is open"),
  // and once under an hour remains only the 1h reminder fires.
  add(
    'voting_24h',
    await query(
      db,
      `${SUBS_CTE}
       SELECT ${SELECT_COLS}, r.id AS ref_key ${roundJoin}
       WHERE r.status = 'VOTING' AND r.voting_deadline > ? AND r.voting_deadline <= ?
         AND l.voting_duration_hours > 24
         AND ${enabled('voting_24h')}
         AND NOT EXISTS (SELECT 1 FROM vote_receipts vr WHERE vr.round_id = r.id AND vr.voter_user_id = s.user_id)
         ${notLogged('voting_24h', 'r.id')}
       LIMIT ${MAX_PER_RUN}`,
      in1h,
      in24h
    )
  );

  add(
    'voting_1h',
    await query(
      db,
      `${SUBS_CTE}
       SELECT ${SELECT_COLS}, r.id AS ref_key ${roundJoin}
       WHERE r.status = 'VOTING' AND r.voting_deadline > ? AND r.voting_deadline <= ?
         AND ${enabled('voting_1h')}
         AND NOT EXISTS (SELECT 1 FROM vote_receipts vr WHERE vr.round_id = r.id AND vr.voter_user_id = s.user_id)
         ${notLogged('voting_1h', 'r.id')}
       LIMIT ${MAX_PER_RUN}`,
      nowIso,
      in1h
    )
  );

  add(
    'round_concluded',
    await query(
      db,
      `${SUBS_CTE}
       SELECT ${SELECT_COLS}, r.id AS ref_key ${roundJoin}
       WHERE r.status = 'RESULTS' AND r.updated_at >= ? AND r.updated_at >= s.since
         AND ${enabled('round_concluded')}
         ${notLogged('round_concluded', 'r.id')}
       LIMIT ${MAX_PER_RUN}`,
      cutoff
    )
  );

  add(
    'league_concluded',
    await query(
        db,
        `${SUBS_CTE}
         SELECT ${LEAGUE_COLS}, l.id AS ref_key
         FROM leagues l
         JOIN league_members lm ON lm.league_id = l.id
         JOIN subs s ON s.user_id = lm.user_id
         LEFT JOIN groups g ON g.id = l.group_id
         WHERE l.completed_at IS NOT NULL AND l.completed_at >= ? AND l.completed_at >= s.since
           AND ${enabled('league_concluded')}
           ${notLogged('league_concluded', 'l.id')}
         LIMIT ${MAX_PER_RUN}`,
        cutoff
    )
  );

  return out;
}

export function buildPayload(kind: NotificationKind, c: Candidate): PushPayload {
  const league = clip(c.league_name, 60);
  const roundLabel = c.round_number != null ? `Round ${c.round_number}` : 'Round';
  const prompt = c.prompt ? ` “${clip(c.prompt, 70)}”` : '';
  const roundUrl = c.round_id ? `/league/${c.league_id}/round/${c.round_id}` : `/league/${c.league_id}`;
  const tag = `${kind}:${c.ref_key}`;

  switch (kind) {
    case 'clan_league_started':
      return {
        title: `New league in ${clip(c.clan_name ?? 'your clan', 40)}`,
        body: `${league} just started. Jump in!`,
        url: `/league/${c.league_id}`,
        tag,
      };
    case 'submissions_open':
      return {
        title: `${roundLabel} is open for picks`,
        body: `${league}:${prompt || ' submit your track.'}`,
        url: roundUrl,
        tag,
      };
    case 'voting_open':
      return {
        title: `Voting is open for ${roundLabel}`,
        body: `${league}: time to cast your ballot.`,
        url: roundUrl,
        tag,
      };
    case 'voting_24h':
      return {
        title: 'Voting closes in about 24 hours',
        body: `${league}, ${roundLabel}: you haven't voted yet.`,
        url: roundUrl,
        tag,
      };
    case 'voting_1h':
      return {
        title: 'Voting closes in about an hour',
        body: `${league}, ${roundLabel}: last call to cast your ballot.`,
        url: roundUrl,
        tag,
      };
    case 'round_concluded':
      return {
        title: `${roundLabel} results are in`,
        body: `${league}: see who took the round.`,
        url: roundUrl,
        tag,
      };
    case 'league_concluded':
      return {
        title: 'League complete',
        body: `${league} is finished. Check the final standings.`,
        url: `/league/${c.league_id}`,
        tag,
      };
  }
}

export interface PushSubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function sendToUser(
  env: Env,
  userId: string,
  payload: PushPayload,
  subsCache?: Map<string, PushSubRow[]>
): Promise<{ sent: number; failed: number }> {
  let subs = subsCache?.get(userId);
  if (!subs) {
    const res = await env.DB.prepare(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?'
    )
      .bind(userId)
      .all<PushSubRow>();
    subs = res.results ?? [];
    subsCache?.set(userId, subs);
  }
  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    const result = await sendWebPush(env, sub, payload);
    if (result === 'sent') sent += 1;
    else if (result === 'gone') {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?')
        .bind(sub.endpoint)
        .run();
    } else failed += 1;
  }
  return { sent, failed };
}

/**
 * Scans game state for events that should notify subscribed users and pushes each at most once.
 * Safe to call from cron and after mutations: dedupe is a primary-key insert into
 * notification_log, claimed before sending.
 */
export async function dispatchNotifications(
  env: Env,
  now = new Date()
): Promise<{ candidates: number; sent: number }> {
  if (!isPushConfigured(env)) return { candidates: 0, sent: 0 };
  const candidates = await collectCandidates(env.DB, now);
  const subsCache = new Map<string, PushSubRow[]>();
  let sent = 0;

  for (const { kind, row } of candidates) {
    const claim = await env.DB.prepare(
      'INSERT OR IGNORE INTO notification_log (user_id, kind, ref_key, created_at) VALUES (?, ?, ?, ?)'
    )
      .bind(row.user_id, kind, row.ref_key, now.toISOString())
      .run();
    if (!claim.meta?.changes) continue;

    const result = await sendToUser(env, row.user_id, buildPayload(kind, row), subsCache);
    if (result.sent > 0) {
      sent += 1;
    } else if (result.failed > 0) {
      // Every device failed transiently: release the claim so the next run retries.
      await env.DB.prepare(
        'DELETE FROM notification_log WHERE user_id = ? AND kind = ? AND ref_key = ?'
      )
        .bind(row.user_id, kind, row.ref_key)
        .run();
    }
  }
  return { candidates: candidates.length, sent };
}
