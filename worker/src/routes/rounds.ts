import { Hono } from 'hono';
import {
  addHoursIso,
  normalizePacingMode,
  syncRoundDeadline,
  transitionRoundToVoting,
} from '../lib/deadlines';
import { syncLeagueCompletionAndRelationships } from '../lib/relationships';
import {
  computeEffectiveDownvoteBudget,
  computeEffectivePointBudget,
  computeLiveRoundResults,
  computeRoundResults,
} from '../lib/scoring';
import { hydrateMissingSubmissionArt } from '../lib/spotifyApp';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type {
  AppVariables,
  Env,
  LeagueMemberRow,
  LeagueRow,
  RoundRow,
  RoundStatus,
  SubmissionRow,
  VoteReceiptRow,
  VoteRow,
} from '../types';

const rounds = new Hono<{ Bindings: Env; Variables: AppVariables }>();

rounds.use('*', requireAuth);

const VALID_STATUSES = new Set<RoundStatus>(['DRAFT', 'SUBMITTING', 'VOTING', 'RESULTS']);

function serializeRound(row: RoundRow) {
  return {
    id: row.id,
    leagueId: row.league_id,
    roundNumber: row.round_number,
    prompt: row.prompt,
    description: row.description,
    status: row.status,
    opensAt: row.opens_at ?? null,
    submissionDeadline: row.submission_deadline,
    votingDeadline: row.voting_deadline,
    spotifyPlaylistId: row.spotify_playlist_id,
    spotifyPlaylistUrl: row.spotify_playlist_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeMySubmission(sub: SubmissionRow) {
  return {
    id: sub.id,
    slotIndex: sub.slot_index,
    spotifyTrackId: sub.spotify_track_id,
    trackName: sub.track_name,
    artistNames: sub.artist_names,
    albumName: sub.album_name,
    albumArtUrl: sub.album_art_url,
    durationMs: sub.duration_ms,
    spotifyUrl: sub.spotify_url,
    note: sub.note,
    hideNoteUntilResults: Boolean(sub.hide_note_until_results),
    createdAt: sub.created_at,
    updatedAt: sub.updated_at,
  };
}

rounds.post('/leagues/:leagueId/rounds', (c) => {
  return c.json({ error: 'New rounds cannot be added once a league has been created.' }, 403);
});

rounds.get('/rounds/:roundId', async (c) => {
  const user = getAuthUser(c);
  const roundId = c.req.param('roundId');

  let round = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
  if (!round) {
    return c.json({ error: 'Round not found.' }, 404);
  }

  const membership = await c.env.DB.prepare(
    'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
  )
    .bind(round.league_id, user.id)
    .first<{ role: string }>();

  if (!membership) {
    return c.json({ error: 'You are not a member of this league.' }, 403);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(round.league_id)
    .first<LeagueRow>();
  if (!league) {
    return c.json({ error: 'League not found.' }, 404);
  }

  if (round.status === 'DRAFT') {
    const activeRoundsRes = await c.env.DB.prepare(
      `SELECT * FROM rounds
       WHERE league_id = ? AND id != ? AND status IN ('SUBMITTING', 'VOTING')
       ORDER BY round_number ASC`
    )
      .bind(round.league_id, round.id)
      .all<RoundRow>();
    for (const active of activeRoundsRes.results ?? []) {
      await syncRoundDeadline(c.env.DB, active, league);
    }
    const reloaded = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
      .bind(roundId)
      .first<RoundRow>();
    if (reloaded) {
      round = reloaded;
    }
  }

  round = await syncRoundDeadline(c.env.DB, round, league);

  const blockingRoundRow =
    round.status === 'DRAFT'
      ? await c.env.DB.prepare(
          `SELECT id, round_number, status FROM rounds
           WHERE league_id = ?
             AND id != ?
             AND (status IN ('SUBMITTING', 'VOTING') OR (status = 'DRAFT' AND round_number < ?))
           ORDER BY round_number ASC
           LIMIT 1`
        )
          .bind(round.league_id, round.id, round.round_number)
          .first<{ id: string; round_number: number; status: RoundStatus }>()
      : null;

  const membersRes = await c.env.DB.prepare(
    `SELECT lm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
     FROM league_members lm
     JOIN users u ON u.id = lm.user_id
     WHERE lm.league_id = ?
     ORDER BY CASE WHEN lm.role = 'host' THEN 0 ELSE 1 END, lm.joined_at ASC`
  )
    .bind(round.league_id)
    .all<LeagueMemberRow>();
  const members = membersRes.results ?? [];

  const subsRes = await c.env.DB.prepare(
    'SELECT * FROM submissions WHERE round_id = ? ORDER BY COALESCE(ballot_order, 999999) ASC, created_at ASC'
  )
    .bind(roundId)
    .all<SubmissionRow>();
  let submissions = subsRes.results ?? [];

  if (round.status === 'VOTING' || round.status === 'RESULTS') {
    submissions = await hydrateMissingSubmissionArt(c.env.DB, c.env, submissions);
  } else {
    const ownSubmissions = submissions.filter((s) => s.user_id === user.id);
    if (ownSubmissions.length > 0) {
      const hydratedOwn = await hydrateMissingSubmissionArt(c.env.DB, c.env, ownSubmissions);
      const byId = new Map(hydratedOwn.map((s) => [s.id, s]));
      submissions = submissions.map((s) => byId.get(s.id) ?? s);
    }
  }

  const receiptsRes = await c.env.DB.prepare('SELECT * FROM vote_receipts WHERE round_id = ?')
    .bind(roundId)
    .all<VoteReceiptRow>();
  const voteReceipts = new Set((receiptsRes.results ?? []).map((r) => r.voter_user_id));

  const subCountByUser = new Map<string, number>();
  for (const s of submissions) {
    subCountByUser.set(s.user_id, (subCountByUser.get(s.user_id) ?? 0) + 1);
  }

  const memberStatus = members.map((m) => {
    const count = subCountByUser.get(m.user_id) ?? 0;
    return {
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
      role: m.role,
      submissionCount: count,
      hasSubmitted: count > 0,
      hasVoted: voteReceipts.has(m.user_id),
    };
  });

  const mySubmissions = submissions
    .filter((s) => s.user_id === user.id)
    .sort((a, b) => a.slot_index - b.slot_index)
    .map(serializeMySubmission);

  const myVotesRes = await c.env.DB.prepare(
    'SELECT submission_id, points, comment FROM votes WHERE round_id = ? AND voter_user_id = ?'
  )
    .bind(roundId, user.id)
    .all<Pick<VoteRow, 'submission_id' | 'points' | 'comment'>>();

  const myVotes = (myVotesRes.results ?? []).map((v) => ({
    submissionId: v.submission_id,
    points: v.points,
    comment: v.comment,
  }));

  const scoringRules = {
    pointsPerRound: league.points_per_round,
    maxPointsPerSong: league.max_points_per_song,
    downvotesPerRound: league.downvotes_per_round,
    maxDownvotesPerSong: league.max_downvotes_per_song ?? 1,
    requireAllDownvotes: Boolean(league.require_all_downvotes),
  };

  const otherTracksCount = submissions.filter((s) => s.user_id !== user.id).length;
  const effectivePointBudget = computeEffectivePointBudget(scoringRules, otherTracksCount);
  const effectiveDownvoteBudget = computeEffectiveDownvoteBudget(scoringRules, otherTracksCount);

  const hasVoted = voteReceipts.has(user.id);

  // Strict server-side anonymity:
  // - DRAFT / SUBMITTING: never return other players' tracks
  // - VOTING: return shuffled ballotTracks WITHOUT user_id, submitter details, or comments;
  //           if the viewer has already voted, also return anonymized liveResults so far
  //           (scores only — no submitter notes or voting comments)
  // - RESULTS: return full ranked breakdown with submitters, votes, and comments
  const ballotTracks =
    round.status === 'VOTING'
      ? submissions.map((s) => {
          // Comments (submitter notes) are never revealed before final results.
          const isOwnSubmission = s.user_id === user.id;
          return {
            id: s.id,
            spotifyTrackId: s.spotify_track_id,
            trackName: s.track_name,
            artistNames: s.artist_names,
            albumName: s.album_name,
            albumArtUrl: s.album_art_url,
            durationMs: s.duration_ms,
            spotifyUrl: s.spotify_url,
            note: '',
            noteHiddenUntilResults: isOwnSubmission && s.note.trim().length > 0,
            isOwnSubmission,
          };
        })
      : [];

  let liveResults = null;
  let results = null;

  if (round.status === 'VOTING' && hasVoted) {
    const allVotesRes = await c.env.DB.prepare('SELECT * FROM votes WHERE round_id = ?')
      .bind(roundId)
      .all<VoteRow>();
    liveResults = computeLiveRoundResults(submissions, allVotesRes.results ?? [], members, user.id);
  } else if (round.status === 'RESULTS') {
    const allVotesRes = await c.env.DB.prepare('SELECT * FROM votes WHERE round_id = ?')
      .bind(roundId)
      .all<VoteRow>();
    results = computeRoundResults(submissions, allVotesRes.results ?? [], members);
  }

  return c.json({
    league: {
      id: league.id,
      name: league.name,
      inviteCode: league.invite_code,
      hostUserId: league.host_user_id,
      role: membership.role,
      accentTheme: league.accent_theme,
      rules: {
        songsPerRound: league.songs_per_round,
        ...scoringRules,
      },
      deadlines: {
        mode: normalizePacingMode(league.deadline_mode),
        submissionDurationHours: league.submission_duration_hours ?? 72,
        votingDurationHours: league.voting_duration_hours ?? 96,
        breakBetweenRoundsHours: league.break_between_rounds_hours ?? 0,
      },
    },
    round: serializeRound(round),
    blockingRound: blockingRoundRow
      ? {
          id: blockingRoundRow.id,
          roundNumber: blockingRoundRow.round_number,
          status: blockingRoundRow.status,
        }
      : null,
    memberStatus,
    mySubmissions,
    ballotTracks,
    myVotes,
    hasVoted,
    effectivePointBudget,
    effectiveDownvoteBudget,
    liveResults,
    liveVotedCount: voteReceipts.size,
    results,
  });
});

rounds.patch('/rounds/:roundId', async (c) => {
  const user = getAuthUser(c);
  const roundId = c.req.param('roundId');

  const round = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
  if (!round) {
    return c.json({ error: 'Round not found.' }, 404);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(round.league_id)
    .first<LeagueRow>();
  if (!league || league.host_user_id !== user.id) {
    return c.json({ error: 'Only the league host can update this round.' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }
  const input = body as Record<string, unknown>;

  const prompt =
    typeof input.prompt === 'string' && input.prompt.trim().length >= 2
      ? input.prompt.trim().slice(0, 120)
      : round.prompt;
  const description =
    typeof input.description === 'string'
      ? input.description.trim().slice(0, 400)
      : round.description;
  let opensAt =
    input.opensAt !== undefined
      ? typeof input.opensAt === 'string' && input.opensAt.trim()
        ? input.opensAt.trim()
        : null
      : round.opens_at ?? null;
  let submissionDeadline =
    input.submissionDeadline !== undefined
      ? typeof input.submissionDeadline === 'string' && input.submissionDeadline.trim()
        ? input.submissionDeadline.trim()
        : null
      : round.submission_deadline;
  let votingDeadline =
    input.votingDeadline !== undefined
      ? typeof input.votingDeadline === 'string' && input.votingDeadline.trim()
        ? input.votingDeadline.trim()
        : null
      : round.voting_deadline;

  let spotifyPlaylistId = round.spotify_playlist_id;
  let spotifyPlaylistUrl = round.spotify_playlist_url;
  if (input.spotifyPlaylistUrl !== undefined) {
    if (input.spotifyPlaylistUrl === null || input.spotifyPlaylistUrl === '') {
      spotifyPlaylistId = null;
      spotifyPlaylistUrl = null;
    } else if (
      typeof input.spotifyPlaylistUrl === 'string' &&
      input.spotifyPlaylistUrl.startsWith('https://open.spotify.com/playlist/')
    ) {
      spotifyPlaylistUrl = input.spotifyPlaylistUrl.trim();
      spotifyPlaylistId =
        typeof input.spotifyPlaylistId === 'string' ? input.spotifyPlaylistId.trim() : null;
    } else {
      return c.json({ error: 'Invalid Spotify playlist URL.' }, 400);
    }
  }

  let nextStatus = round.status;
  if (input.status !== undefined) {
    if (typeof input.status !== 'string' || !VALID_STATUSES.has(input.status as RoundStatus)) {
      return c.json({ error: 'Invalid round status.' }, 400);
    }
    nextStatus = input.status as RoundStatus;
    if (round.status === 'VOTING' && nextStatus === 'RESULTS') {
      return c.json(
        { error: 'Results are revealed automatically once voting is complete.' },
        400
      );
    }
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();

  if (nextStatus === 'SUBMITTING' && round.status !== 'SUBMITTING') {
    const activeRoundsRes = await c.env.DB.prepare(
      `SELECT * FROM rounds
       WHERE league_id = ? AND id != ? AND status IN ('SUBMITTING', 'VOTING')
       ORDER BY round_number ASC`
    )
      .bind(round.league_id, round.id)
      .all<RoundRow>();
    for (const active of activeRoundsRes.results ?? []) {
      await syncRoundDeadline(c.env.DB, active, league, nowDate);
    }

    const blockingRound = await c.env.DB.prepare(
      `SELECT id, round_number, status FROM rounds
       WHERE league_id = ?
         AND id != ?
         AND (status IN ('SUBMITTING', 'VOTING') OR (status = 'DRAFT' AND round_number < ?))
       ORDER BY round_number ASC
       LIMIT 1`
    )
      .bind(round.league_id, round.id, round.round_number)
      .first<{ id: string; round_number: number; status: RoundStatus }>();

    if (blockingRound) {
      const reason =
        blockingRound.status === 'SUBMITTING'
          ? `Round ${blockingRound.round_number} is still accepting submissions.`
          : blockingRound.status === 'VOTING'
            ? `Round ${blockingRound.round_number} is still in voting.`
            : `Round ${blockingRound.round_number} has not started yet.`;
      return c.json(
        {
          error: `${reason} Each round must complete before future rounds can be opened.`,
        },
        409
      );
    }
  }

  if (nextStatus === 'SUBMITTING' && round.status === 'DRAFT') {
    opensAt = now;
    const existingSubMs = submissionDeadline ? Date.parse(submissionDeadline) : NaN;
    if (!Number.isFinite(existingSubMs) || existingSubMs <= nowDate.getTime()) {
      submissionDeadline = addHoursIso(nowDate, league.submission_duration_hours);
    }
    const existingVoteMs = votingDeadline ? Date.parse(votingDeadline) : NaN;
    if (
      !Number.isFinite(existingVoteMs) ||
      existingVoteMs <= Date.parse(submissionDeadline!)
    ) {
      votingDeadline = addHoursIso(
        new Date(submissionDeadline!),
        league.voting_duration_hours
      );
    }
  }

  if (nextStatus === 'VOTING' && round.status !== 'VOTING') {
    await c.env.DB.prepare(
      `UPDATE rounds
       SET prompt = ?, description = ?, opens_at = ?, submission_deadline = ?,
           voting_deadline = ?, spotify_playlist_id = ?, spotify_playlist_url = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        prompt,
        description,
        opensAt,
        submissionDeadline,
        votingDeadline,
        spotifyPlaylistId,
        spotifyPlaylistUrl,
        now,
        roundId
      )
      .run();

    const refreshed: RoundRow = {
      ...round,
      prompt,
      description,
      opens_at: opensAt,
      submission_deadline: submissionDeadline,
      voting_deadline: votingDeadline,
      spotify_playlist_id: spotifyPlaylistId,
      spotify_playlist_url: spotifyPlaylistUrl,
    };

    const moved = await transitionRoundToVoting(c.env.DB, refreshed, league, nowDate, {
      early: false,
    });
    if (!moved) {
      return c.json({ error: 'At least one track must be submitted before opening voting.' }, 400);
    }
  } else {
    await c.env.DB.prepare(
      `UPDATE rounds
       SET prompt = ?, description = ?, status = ?, opens_at = ?, submission_deadline = ?,
           voting_deadline = ?, spotify_playlist_id = ?, spotify_playlist_url = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        prompt,
        description,
        nextStatus,
        opensAt,
        submissionDeadline,
        votingDeadline,
        spotifyPlaylistId,
        spotifyPlaylistUrl,
        now,
        roundId
      )
      .run();
  }

  if (nextStatus !== round.status && (nextStatus === 'RESULTS' || round.status === 'RESULTS')) {
    await syncLeagueCompletionAndRelationships(c.env.DB, round.league_id, nowDate);
  }

  const updated = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();

  return c.json({ round: serializeRound(updated!) });
});

export default rounds;

