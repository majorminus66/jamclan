import { shuffleIndices } from './crypto';
import { syncLeagueCompletionAndRelationships } from './relationships';
import type { LeagueRow, PacingMode, RoundRow, RoundStatus, ScheduleApplyScope } from '../types';

type ScheduleLeagueConfig = Pick<
  LeagueRow,
  'deadline_mode' | 'submission_duration_hours' | 'voting_duration_hours' | 'break_between_rounds_hours'
>;

export interface RoundScheduleWindow {
  opensAt: string;
  submissionDeadline: string;
  votingDeadline: string;
}

export function normalizePacingMode(value: unknown): PacingMode {
  if (typeof value !== 'string') return 'steady';
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'accelerated') return 'accelerated';
  if (trimmed === 'speedy' || trimmed === 'aggressive') return 'speedy';
  if (trimmed === 'steady' || trimmed === 'fixed' || trimmed === 'manual') return 'steady';
  return 'steady';
}

export function addHoursIso(from: Date, hours: number): string {
  const baseMs = Number.isNaN(from.getTime()) ? Date.now() : from.getTime();
  const safeHours = Number.isFinite(hours) && hours >= 0 ? hours : 24;
  return new Date(baseMs + safeHours * 3_600_000).toISOString();
}

function isIsoExpired(iso: string | null | undefined, now: Date): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return ts <= now.getTime();
}

function isIsoFuture(iso: string | null | undefined, ref: Date): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return ts > ref.getTime();
}

export function computeRoundScheduleChain(
  league: Pick<
    LeagueRow,
    'submission_duration_hours' | 'voting_duration_hours' | 'break_between_rounds_hours'
  >,
  startAt: Date,
  count: number
): RoundScheduleWindow[] {
  const windows: RoundScheduleWindow[] = [];
  let currentOpen = Number.isNaN(startAt.getTime()) ? new Date() : startAt;
  const breakHours = Math.max(0, league.break_between_rounds_hours ?? 0);

  for (let i = 0; i < count; i++) {
    const opensAt = currentOpen.toISOString();
    const submissionDeadline = addHoursIso(currentOpen, league.submission_duration_hours);
    const votingDeadline = addHoursIso(
      new Date(submissionDeadline),
      league.voting_duration_hours
    );
    windows.push({ opensAt, submissionDeadline, votingDeadline });
    currentOpen = new Date(addHoursIso(new Date(votingDeadline), breakHours));
  }

  return windows;
}

export function computeInitialRoundDeadlines(
  league: Pick<
    LeagueRow,
    'deadline_mode' | 'submission_duration_hours' | 'voting_duration_hours'
  >,
  status: RoundStatus,
  customSubmissionDeadline: string | null,
  customVotingDeadline: string | null,
  now = new Date(),
  customOpensAt: string | null = null
): { opensAt: string; submissionDeadline: string; votingDeadline: string } {
  const parsedOpen = customOpensAt ? new Date(customOpensAt) : now;
  const baseOpen = Number.isNaN(parsedOpen.getTime()) ? now : parsedOpen;
  const opensAt = status === 'DRAFT' ? baseOpen.toISOString() : (customOpensAt ?? now.toISOString());

  const submissionDeadline =
    customSubmissionDeadline ?? addHoursIso(baseOpen, league.submission_duration_hours);
  const subDate = new Date(submissionDeadline);
  const baseForVoting = Number.isNaN(subDate.getTime()) ? baseOpen : subDate;
  const votingDeadline =
    customVotingDeadline ?? addHoursIso(baseForVoting, league.voting_duration_hours);

  return { opensAt, submissionDeadline, votingDeadline };
}

export async function cascadeQueuedDraftRounds(
  db: D1Database,
  leagueId: string,
  league: Pick<
    LeagueRow,
    'submission_duration_hours' | 'voting_duration_hours' | 'break_between_rounds_hours'
  >,
  anchorIso: string,
  now = new Date()
): Promise<void> {
  const draftsRes = await db
    .prepare(
      `SELECT id FROM rounds
       WHERE league_id = ? AND status = 'DRAFT'
       ORDER BY round_number ASC`
    )
    .bind(leagueId)
    .all<{ id: string }>();

  const drafts = draftsRes.results ?? [];
  if (drafts.length === 0) return;

  const breakHours = Math.max(0, league.break_between_rounds_hours ?? 0);
  const anchorDate = new Date(anchorIso);
  const firstOpen = new Date(addHoursIso(anchorDate, breakHours));
  const chain = computeRoundScheduleChain(league, firstOpen, drafts.length);
  const nowIso = now.toISOString();

  const statements = drafts.map((d, i) =>
    db
      .prepare(
        `UPDATE rounds
         SET opens_at = ?, submission_deadline = ?, voting_deadline = ?, updated_at = ?
         WHERE id = ? AND status = 'DRAFT'`
      )
      .bind(chain[i].opensAt, chain[i].submissionDeadline, chain[i].votingDeadline, nowIso, d.id)
  );

  await db.batch(statements);
}

export async function openNextQueuedRoundIfDue(
  db: D1Database,
  leagueId: string,
  league: Pick<
    LeagueRow,
    'submission_duration_hours' | 'voting_duration_hours' | 'break_between_rounds_hours'
  >,
  completedVotingIso: string,
  options: { shiftNow: boolean },
  now = new Date()
): Promise<string | null> {
  const activeBlocking = await db
    .prepare(
      `SELECT id FROM rounds
       WHERE league_id = ? AND status IN ('SUBMITTING', 'VOTING')
       LIMIT 1`
    )
    .bind(leagueId)
    .first<{ id: string }>();

  if (activeBlocking) {
    return null;
  }

  const nextDraft = await db
    .prepare(
      `SELECT * FROM rounds
       WHERE league_id = ? AND status = 'DRAFT'
       ORDER BY round_number ASC
       LIMIT 1`
    )
    .bind(leagueId)
    .first<RoundRow>();

  if (!nextDraft) {
    return null;
  }

  const breakHours = Math.max(0, league.break_between_rounds_hours ?? 0);
  const nowIso = now.toISOString();

  if (options.shiftNow) {
    if (breakHours > 0) {
      await cascadeQueuedDraftRounds(db, leagueId, league, nowIso, now);
      return null;
    }

    const subDeadline = addHoursIso(now, league.submission_duration_hours);
    const voteDeadline = addHoursIso(new Date(subDeadline), league.voting_duration_hours);

    await db
      .prepare(
        `UPDATE rounds
         SET status = 'SUBMITTING', opens_at = ?, submission_deadline = ?, voting_deadline = ?, updated_at = ?
         WHERE id = ? AND status = 'DRAFT'`
      )
      .bind(nowIso, subDeadline, voteDeadline, nowIso, nextDraft.id)
      .run();

    await cascadeQueuedDraftRounds(db, leagueId, league, voteDeadline, now);
    return nextDraft.id;
  }

  const dueAtIso =
    nextDraft.opens_at ?? addHoursIso(new Date(completedVotingIso), breakHours);

  if (!isIsoExpired(dueAtIso, now) && !(breakHours === 0 && !nextDraft.opens_at)) {
    return null;
  }

  const openBase = nextDraft.opens_at ? new Date(nextDraft.opens_at) : now;
  const subDeadline = isIsoFuture(nextDraft.submission_deadline, now)
    ? nextDraft.submission_deadline!
    : addHoursIso(now, league.submission_duration_hours);
  const voteDeadline =
    isIsoFuture(nextDraft.voting_deadline, now) &&
    Date.parse(nextDraft.voting_deadline!) > Date.parse(subDeadline)
      ? nextDraft.voting_deadline!
      : addHoursIso(new Date(subDeadline), league.voting_duration_hours);

  await db
    .prepare(
      `UPDATE rounds
       SET status = 'SUBMITTING', opens_at = ?, submission_deadline = ?, voting_deadline = ?, updated_at = ?
       WHERE id = ? AND status = 'DRAFT'`
    )
    .bind(openBase.toISOString(), subDeadline, voteDeadline, nowIso, nextDraft.id)
    .run();

  return nextDraft.id;
}

export async function transitionRoundToVoting(
  db: D1Database,
  round: RoundRow,
  league: ScheduleLeagueConfig,
  now = new Date(),
  options: { early?: boolean } = {}
): Promise<boolean> {
  const subsRes = await db
    .prepare('SELECT id FROM submissions WHERE round_id = ? ORDER BY created_at ASC')
    .bind(round.id)
    .all<{ id: string }>();
  const subs = subsRes.results ?? [];

  if (subs.length === 0) {
    return false;
  }

  const order = shuffleIndices(subs.length);
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < subs.length; i++) {
    statements.push(
      db.prepare('UPDATE submissions SET ballot_order = ? WHERE id = ?').bind(order[i], subs[i].id)
    );
  }

  const mode = normalizePacingMode(league.deadline_mode);
  let votingDeadline = round.voting_deadline;

  if (options.early && mode === 'speedy') {
    votingDeadline = addHoursIso(now, league.voting_duration_hours);
  } else {
    const existingMs = votingDeadline ? Date.parse(votingDeadline) : NaN;
    if (!Number.isFinite(existingMs) || existingMs <= now.getTime()) {
      votingDeadline = addHoursIso(now, league.voting_duration_hours);
    }
  }

  const nowIso = now.toISOString();
  statements.push(
    db
      .prepare(
        `UPDATE rounds
         SET status = 'VOTING', voting_deadline = ?, updated_at = ?
         WHERE id = ? AND status = ?`
      )
      .bind(votingDeadline, nowIso, round.id, round.status)
  );

  await db.batch(statements);

  if (options.early && mode === 'speedy' && votingDeadline) {
    await cascadeQueuedDraftRounds(db, round.league_id, league, votingDeadline, now);
  }

  return true;
}

export async function syncRoundDeadline(
  db: D1Database,
  round: RoundRow,
  league: ScheduleLeagueConfig,
  now = new Date()
): Promise<RoundRow> {
  if (round.status === 'DRAFT' && round.opens_at && isIsoExpired(round.opens_at, now)) {
    const blocker = await db
      .prepare(
        `SELECT id FROM rounds
         WHERE league_id = ?
           AND id != ?
           AND (status IN ('SUBMITTING', 'VOTING') OR (status = 'DRAFT' AND round_number < ?))
         LIMIT 1`
      )
      .bind(round.league_id, round.id, round.round_number)
      .first<{ id: string }>();

    if (!blocker) {
      const subDeadline = isIsoFuture(round.submission_deadline, now)
        ? round.submission_deadline!
        : addHoursIso(now, league.submission_duration_hours);
      const voteDeadline =
        isIsoFuture(round.voting_deadline, now) &&
        Date.parse(round.voting_deadline!) > Date.parse(subDeadline)
          ? round.voting_deadline!
          : addHoursIso(new Date(subDeadline), league.voting_duration_hours);

      await db
        .prepare(
          `UPDATE rounds
           SET status = 'SUBMITTING', submission_deadline = ?, voting_deadline = ?, updated_at = ?
           WHERE id = ? AND status = 'DRAFT'`
        )
        .bind(subDeadline, voteDeadline, now.toISOString(), round.id)
        .run();

      const updated = await db
        .prepare('SELECT * FROM rounds WHERE id = ?')
        .bind(round.id)
        .first<RoundRow>();
      return updated ?? round;
    }
    return round;
  }

  if (round.status === 'SUBMITTING' && isIsoExpired(round.submission_deadline, now)) {
    const transitioned = await transitionRoundToVoting(db, round, league, now, { early: false });
    if (transitioned) {
      const updated = await db
        .prepare('SELECT * FROM rounds WHERE id = ?')
        .bind(round.id)
        .first<RoundRow>();
      return updated ?? round;
    }
    return round;
  }

  if (round.status === 'VOTING' && isIsoExpired(round.voting_deadline, now)) {
    await db
      .prepare(
        `UPDATE rounds SET status = 'RESULTS', updated_at = ? WHERE id = ? AND status = 'VOTING'`
      )
      .bind(now.toISOString(), round.id)
      .run();

    await openNextQueuedRoundIfDue(
      db,
      round.league_id,
      league,
      round.voting_deadline ?? now.toISOString(),
      { shiftNow: false },
      now
    );

    await syncLeagueCompletionAndRelationships(db, round.league_id, now);

    const updated = await db
      .prepare('SELECT * FROM rounds WHERE id = ?')
      .bind(round.id)
      .first<RoundRow>();
    return updated ?? round;
  }

  return round;
}

export async function checkEarlyAdvance(
  db: D1Database,
  round: RoundRow,
  league: ScheduleLeagueConfig & Pick<LeagueRow, 'songs_per_round'>,
  phase: 'SUBMITTING' | 'VOTING',
  now = new Date()
): Promise<{ autoAdvancedTo: RoundStatus | null; nextRoundOpenedId: string | null }> {
  const mode = normalizePacingMode(league.deadline_mode);
  if (mode === 'steady') {
    return { autoAdvancedTo: null, nextRoundOpenedId: null };
  }

  const memberCountRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM league_members WHERE league_id = ?')
    .bind(round.league_id)
    .first<{ cnt: number }>();
  const memberCount = Number(memberCountRow?.cnt ?? 0);

  if (memberCount < 2) {
    return { autoAdvancedTo: null, nextRoundOpenedId: null };
  }

  if (phase === 'SUBMITTING' && round.status === 'SUBMITTING') {
    const readyRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT user_id FROM submissions
           WHERE round_id = ?
           GROUP BY user_id
           HAVING COUNT(*) >= ?
         )`
      )
      .bind(round.id, league.songs_per_round)
      .first<{ cnt: number }>();

    if (Number(readyRow?.cnt ?? 0) >= memberCount) {
      const moved = await transitionRoundToVoting(db, round, league, now, { early: true });
      return { autoAdvancedTo: moved ? 'VOTING' : null, nextRoundOpenedId: null };
    }
    return { autoAdvancedTo: null, nextRoundOpenedId: null };
  }

  if (phase === 'VOTING' && round.status === 'VOTING') {
    const voteRow = await db
      .prepare('SELECT COUNT(*) AS cnt FROM vote_receipts WHERE round_id = ?')
      .bind(round.id)
      .first<{ cnt: number }>();

    if (Number(voteRow?.cnt ?? 0) >= memberCount) {
      const nowIso = now.toISOString();
      await db
        .prepare(
          `UPDATE rounds SET status = 'RESULTS', updated_at = ? WHERE id = ? AND status = 'VOTING'`
        )
        .bind(nowIso, round.id)
        .run();

      let nextRoundOpenedId: string | null = null;
      if (mode === 'speedy') {
        nextRoundOpenedId = await openNextQueuedRoundIfDue(
          db,
          round.league_id,
          league,
          nowIso,
          { shiftNow: true },
          now
        );
      }

      await syncLeagueCompletionAndRelationships(db, round.league_id, now);

      return { autoAdvancedTo: 'RESULTS', nextRoundOpenedId };
    }
  }

  return { autoAdvancedTo: null, nextRoundOpenedId: null };
}

export async function applyScheduleUpdate(
  db: D1Database,
  leagueId: string,
  league: ScheduleLeagueConfig,
  scope: ScheduleApplyScope,
  now = new Date()
): Promise<void> {
  const active = await db
    .prepare(
      `SELECT * FROM rounds
       WHERE league_id = ? AND status IN ('SUBMITTING', 'VOTING')
       ORDER BY round_number DESC
       LIMIT 1`
    )
    .bind(leagueId)
    .first<RoundRow>();

  const nowIso = now.toISOString();

  if (!active) {
    const draftsRes = await db
      .prepare(
        `SELECT * FROM rounds
         WHERE league_id = ? AND status = 'DRAFT'
         ORDER BY round_number ASC`
      )
      .bind(leagueId)
      .all<RoundRow>();
    const drafts = draftsRes.results ?? [];
    if (drafts.length === 0) return;

    const firstDraft = drafts[0];
    if (scope === 'upcoming') {
      const anchor = firstDraft.voting_deadline ?? nowIso;
      const laterDrafts = drafts.slice(1);
      if (laterDrafts.length === 0) return;
      const firstLaterOpen = new Date(
        addHoursIso(new Date(anchor), Math.max(0, league.break_between_rounds_hours ?? 0))
      );
      const chain = computeRoundScheduleChain(league, firstLaterOpen, laterDrafts.length);
      await db.batch(
        laterDrafts.map((d, i) =>
          db
            .prepare(
              `UPDATE rounds
               SET opens_at = ?, submission_deadline = ?, voting_deadline = ?, updated_at = ?
               WHERE id = ? AND status = 'DRAFT'`
            )
            .bind(
              chain[i].opensAt,
              chain[i].submissionDeadline,
              chain[i].votingDeadline,
              nowIso,
              d.id
            )
        )
      );
      return;
    }

    const startDate =
      firstDraft.opens_at && isIsoFuture(firstDraft.opens_at, now)
        ? new Date(firstDraft.opens_at)
        : now;
    const targets = scope === 'current' ? [firstDraft] : drafts;
    const chain = computeRoundScheduleChain(league, startDate, targets.length);
    await db.batch(
      targets.map((d, i) =>
        db
          .prepare(
            `UPDATE rounds
             SET opens_at = ?, submission_deadline = ?, voting_deadline = ?, updated_at = ?
             WHERE id = ? AND status = 'DRAFT'`
          )
          .bind(
            chain[i].opensAt,
            chain[i].submissionDeadline,
            chain[i].votingDeadline,
            nowIso,
            d.id
          )
      )
    );
    return;
  }

  if (scope === 'upcoming') {
    const anchor = active.voting_deadline ?? nowIso;
    await cascadeQueuedDraftRounds(db, leagueId, league, anchor, now);
    return;
  }

  let newSubDeadline = active.submission_deadline;
  let newVoteDeadline = active.voting_deadline;

  if (active.status === 'SUBMITTING') {
    const baseIso = active.opens_at ?? active.created_at ?? nowIso;
    const baseDate = new Date(baseIso);
    newSubDeadline = addHoursIso(baseDate, league.submission_duration_hours);
    newVoteDeadline = addHoursIso(new Date(newSubDeadline), league.voting_duration_hours);
  } else if (active.status === 'VOTING') {
    newVoteDeadline = addHoursIso(now, league.voting_duration_hours);
  }

  await db
    .prepare(
      `UPDATE rounds
       SET submission_deadline = ?, voting_deadline = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(newSubDeadline, newVoteDeadline, nowIso, active.id)
    .run();

  if (scope === 'all' && newVoteDeadline) {
    await cascadeQueuedDraftRounds(db, leagueId, league, newVoteDeadline, now);
  }
}

export async function syncAllDueRounds(db: D1Database, now = new Date()): Promise<number> {
  const res = await db
    .prepare(
      `SELECT r.*, l.deadline_mode, l.submission_duration_hours, l.voting_duration_hours, l.break_between_rounds_hours
       FROM rounds r
       JOIN leagues l ON l.id = r.league_id
       WHERE r.status IN ('DRAFT', 'SUBMITTING', 'VOTING')
       ORDER BY r.round_number ASC`
    )
    .all<RoundRow & ScheduleLeagueConfig>();

  const rows = res.results ?? [];
  let transitionedCount = 0;

  for (const row of rows) {
    const updated = await syncRoundDeadline(
      db,
      row,
      {
        deadline_mode: row.deadline_mode,
        submission_duration_hours: row.submission_duration_hours,
        voting_duration_hours: row.voting_duration_hours,
        break_between_rounds_hours: row.break_between_rounds_hours,
      },
      now
    );
    if (updated.status !== row.status) {
      transitionedCount += 1;
    }
  }

  return transitionedCount;
}
