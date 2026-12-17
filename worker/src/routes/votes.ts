import { Hono } from 'hono';
import { generateId } from '../lib/crypto';
import { checkEarlyAdvance, syncRoundDeadline } from '../lib/deadlines';
import { type BallotEntryInput, validateBallot } from '../lib/scoring';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type { AppVariables, Env, LeagueRow, RoundRow } from '../types';

const votes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

votes.use('*', requireAuth);

votes.put('/:roundId/votes', async (c) => {
  const user = getAuthUser(c);
  const roundId = c.req.param('roundId');

  let round = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
  if (!round) {
    return c.json({ error: 'Round not found.' }, 404);
  }

  const member = await c.env.DB.prepare(
    'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
  )
    .bind(round.league_id, user.id)
    .first();
  if (!member) {
    return c.json({ error: 'You are not a member of this league.' }, 403);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(round.league_id)
    .first<LeagueRow>();
  if (!league) {
    return c.json({ error: 'League not found.' }, 404);
  }

  round = await syncRoundDeadline(c.env.DB, round, league);

  if (round.status !== 'VOTING') {
    return c.json({ error: 'Voting is not currently open for this round.' }, 400);
  }

  const existingReceipt = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM vote_receipts WHERE round_id = ? AND voter_user_id = ?'
  )
    .bind(roundId, user.id)
    .first();
  if (existingReceipt) {
    return c.json({ error: 'Your ballot has already been submitted and cannot be changed.' }, 409);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !Array.isArray((body as { votes?: unknown }).votes)) {
    return c.json({ error: 'Request body must contain a votes array.' }, 400);
  }

  const entries = (body as { votes: BallotEntryInput[] }).votes;

  const subsRes = await c.env.DB.prepare('SELECT id, user_id FROM submissions WHERE round_id = ?')
    .bind(roundId)
    .all<{ id: string; user_id: string }>();
  const submissions = subsRes.results ?? [];

  const validation = validateBallot({
    rules: {
      pointsPerRound: league.points_per_round,
      maxPointsPerSong: league.max_points_per_song,
      downvotesPerRound: league.downvotes_per_round,
      maxDownvotesPerSong: league.max_downvotes_per_song ?? 1,
      requireAllDownvotes: Boolean(league.require_all_downvotes),
    },
    entries,
    submissions,
    voterUserId: user.id,
  });

  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('DELETE FROM votes WHERE round_id = ? AND voter_user_id = ?').bind(
      roundId,
      user.id
    ),
  ];

  for (const entry of validation.entries) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO votes (id, round_id, voter_user_id, submission_id, points, comment, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        generateId(),
        roundId,
        user.id,
        entry.submissionId,
        entry.points,
        entry.comment,
        now
      )
    );
  }

  statements.push(
    c.env.DB.prepare(
      `INSERT INTO vote_receipts (round_id, voter_user_id, submitted_at)
       VALUES (?, ?, ?)
       ON CONFLICT(round_id, voter_user_id) DO UPDATE SET submitted_at = excluded.submitted_at`
    ).bind(roundId, user.id, now)
  );

  await c.env.DB.batch(statements);

  const { autoAdvancedTo, nextRoundOpenedId } = await checkEarlyAdvance(
    c.env.DB,
    round,
    league,
    'VOTING'
  );

  return c.json({
    ok: true,
    effectivePointBudget: validation.effectivePointBudget,
    effectiveDownvoteBudget: validation.effectiveDownvoteBudget,
    votes: validation.entries,
    autoAdvancedTo,
    nextRoundOpenedId,
  });
});

export default votes;
