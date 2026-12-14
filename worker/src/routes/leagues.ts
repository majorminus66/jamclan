import { Hono } from 'hono';
import { generateId, generateInviteCode } from '../lib/crypto';
import {
  applyScheduleUpdate,
  computeRoundScheduleChain,
  normalizePacingMode,
  syncRoundDeadline,
} from '../lib/deadlines';
import {
  getLeagueRelationshipsFromDb,
  getUserRelationshipsFromDb,
  syncLeagueCompletionAndRelationships,
} from '../lib/relationships';
import { computeLeagueLeaderboard } from '../lib/scoring';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type {
  AppVariables,
  Env,
  GroupRow,
  LeagueMemberRow,
  LeagueRow,
  PacingMode,
  RoundRow,
  ScheduleApplyScope,
  SubmissionRow,
  VoteRow,
} from '../types';

const leagues = new Hono<{ Bindings: Env; Variables: AppVariables }>();

leagues.use('*', requireAuth);

const VALID_THEMES = new Set(['aurora', 'rose', 'violet', 'sky']);

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function serializeLeague(
  row: LeagueRow,
  role: string,
  extra: { groupName?: string | null; isCompleted?: boolean } = {}
) {
  const completedAt = row.completed_at ?? null;
  const isCompleted = extra.isCompleted ?? Boolean(completedAt);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    inviteCode: row.invite_code,
    hostUserId: row.host_user_id,
    role,
    accentTheme: row.accent_theme,
    groupId: row.group_id ?? null,
    groupName: extra.groupName ?? null,
    completedAt,
    isCompleted,
    rules: {
      songsPerRound: row.songs_per_round,
      pointsPerRound: row.points_per_round,
      maxPointsPerSong: row.max_points_per_song,
      downvotesPerRound: row.downvotes_per_round,
      maxDownvotesPerSong: row.max_downvotes_per_song ?? 1,
      requireAllDownvotes: Boolean(row.require_all_downvotes),
    },
    deadlines: {
      mode: normalizePacingMode(row.deadline_mode),
      submissionDurationHours: row.submission_duration_hours ?? 72,
      votingDurationHours: row.voting_duration_hours ?? 96,
      breakBetweenRoundsHours: row.break_between_rounds_hours ?? 0,
    },
    createdAt: row.created_at,
  };
}

leagues.get('/', async (c) => {
  const user = getAuthUser(c);

  const memberLeagues = await c.env.DB.prepare(
    `SELECT l.*, lm.role, g.name AS group_name
     FROM leagues l
     JOIN league_members lm ON lm.league_id = l.id
     LEFT JOIN groups g ON g.id = l.group_id
     WHERE lm.user_id = ?
     ORDER BY l.created_at DESC`
  )
    .bind(user.id)
    .all<LeagueRow & { role: string; group_name: string | null }>();

  const rows = memberLeagues.results ?? [];
  if (rows.length === 0) {
    return c.json({ leagues: [] });
  }

  const results = await Promise.all(
    rows.map(async (league) => {
      const membersRes = await c.env.DB.prepare(
        `SELECT lm.user_id, lm.role, u.username, u.display_name, u.avatar_hue, u.avatar_url
         FROM league_members lm
         JOIN users u ON u.id = lm.user_id
         WHERE lm.league_id = ?
         ORDER BY CASE WHEN lm.role = 'host' THEN 0 ELSE 1 END, lm.joined_at ASC`
      )
        .bind(league.id)
        .all<LeagueMemberRow>();

      const members = membersRes.results ?? [];

      const roundsRes = await c.env.DB.prepare(
        `SELECT * FROM rounds WHERE league_id = ? ORDER BY round_number DESC`
      )
        .bind(league.id)
        .all<RoundRow>();
      const rawRounds = roundsRes.results ?? [];

      const syncedAsc: RoundRow[] = [];
      for (const r of [...rawRounds].reverse()) {
        if (r.status === 'SUBMITTING' || r.status === 'VOTING' || (r.status === 'DRAFT' && r.opens_at)) {
          syncedAsc.push(await syncRoundDeadline(c.env.DB, r, league));
        } else {
          syncedAsc.push(r);
        }
      }
      const rounds = syncedAsc.reverse();
      const isCompleted = rounds.length > 0 && rounds.every((r) => r.status === 'RESULTS');

      const activeRoundRow =
        rounds.find((r) => r.status === 'VOTING' || r.status === 'SUBMITTING') ??
        rounds.find((r) => r.status === 'RESULTS') ??
        [...rounds].reverse().find((r) => r.status === 'DRAFT') ??
        null;

      let activeRound = null;
      if (activeRoundRow) {
        const subUsersRes = await c.env.DB.prepare(
          'SELECT DISTINCT user_id FROM submissions WHERE round_id = ?'
        )
          .bind(activeRoundRow.id)
          .all<{ user_id: string }>();
        const subUsers = new Set((subUsersRes.results ?? []).map((s) => s.user_id));

        const voteUsersRes = await c.env.DB.prepare(
          'SELECT voter_user_id FROM vote_receipts WHERE round_id = ?'
        )
          .bind(activeRoundRow.id)
          .all<{ voter_user_id: string }>();
        const voteUsers = new Set((voteUsersRes.results ?? []).map((v) => v.voter_user_id));

        activeRound = {
          id: activeRoundRow.id,
          roundNumber: activeRoundRow.round_number,
          prompt: activeRoundRow.prompt,
          status: activeRoundRow.status,
          opensAt: activeRoundRow.opens_at,
          submissionDeadline: activeRoundRow.submission_deadline,
          votingDeadline: activeRoundRow.voting_deadline,
          spotifyPlaylistUrl: activeRoundRow.spotify_playlist_url,
          submittedCount: subUsers.size,
          votedCount: voteUsers.size,
          userHasSubmitted: subUsers.has(user.id),
          userHasVoted: voteUsers.has(user.id),
        };
      }

      return {
        ...serializeLeague(league, league.role, {
          groupName: league.group_name ?? null,
          isCompleted,
        }),
        memberCount: members.length,
        membersPreview: members.slice(0, 6).map((m) => ({
          userId: m.user_id,
          displayName: m.display_name ?? 'Player',
          username: m.username ?? 'player',
          avatarHue: m.avatar_hue ?? 220,
          avatarUrl: m.avatar_url ?? null,
          role: m.role,
        })),
        totalRounds: rounds.length,
        activeRound,
      };
    })
  );

  return c.json({ leagues: results });
});

leagues.post('/', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const input = body as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (name.length < 2) {
    return c.json({ error: 'League name must be at least 2 characters.' }, 400);
  }

  const description =
    typeof input.description === 'string' ? input.description.trim().slice(0, 280) : '';
  const songsPerRound = clampInt(input.songsPerRound, 1, 1, 3);
  const pointsPerRound = clampInt(input.pointsPerRound, 10, 1, 50);
  const maxPointsPerSong = clampInt(
    input.maxPointsPerSong,
    Math.min(5, pointsPerRound),
    1,
    pointsPerRound
  );
  const downvotesPerRound = clampInt(input.downvotesPerRound, 1, 0, 20);
  const maxDownvotesPerSong = clampInt(
    input.maxDownvotesPerSong,
    1,
    1,
    Math.max(1, downvotesPerRound)
  );
  const requireAllDownvotes = input.requireAllDownvotes ? 1 : 0;
  const deadlineMode: PacingMode = normalizePacingMode(input.deadlineMode);
  const submissionDurationHours = clampInt(input.submissionDurationHours, 72, 1, 336);
  const votingDurationHours = clampInt(input.votingDurationHours, 96, 1, 336);
  const breakBetweenRoundsHours = clampInt(input.breakBetweenRoundsHours, 0, 0, 168);
  const accentTheme =
    typeof input.accentTheme === 'string' && VALID_THEMES.has(input.accentTheme)
      ? input.accentTheme
      : 'aurora';

  const groupId =
    typeof input.groupId === 'string' && input.groupId.trim() ? input.groupId.trim() : null;
  let groupRow: GroupRow | null = null;
  let groupMembersToInvite: Array<{ user_id: string }> = [];

  if (groupId) {
    const memberCheck = await c.env.DB.prepare(
      'SELECT role FROM group_members WHERE group_id = ? AND user_id = ?'
    )
      .bind(groupId, user.id)
      .first<{ role: string }>();

    if (!memberCheck) {
      return c.json({ error: 'You are not a member of that group.' }, 403);
    }

    groupRow = await c.env.DB.prepare('SELECT * FROM groups WHERE id = ?')
      .bind(groupId)
      .first<GroupRow>();
    if (!groupRow) {
      return c.json({ error: 'Group not found.' }, 404);
    }

    const gmRes = await c.env.DB.prepare('SELECT user_id FROM group_members WHERE group_id = ?')
      .bind(groupId)
      .all<{ user_id: string }>();
    groupMembersToInvite = gmRes.results ?? [];
  }

  const rawStartsAt =
    typeof input.firstRoundStartsAt === 'string' && input.firstRoundStartsAt.trim()
      ? input.firstRoundStartsAt.trim()
      : null;
  const parsedStart = rawStartsAt ? new Date(rawStartsAt) : null;
  if (rawStartsAt && (!parsedStart || Number.isNaN(parsedStart.getTime()))) {
    return c.json({ error: 'Invalid league kickoff date/time.' }, 400);
  }

  let initialRounds: Array<{ prompt: string; description: string }> = [];
  if (input.rounds !== undefined) {
    if (!Array.isArray(input.rounds) || input.rounds.length === 0 || input.rounds.length > 25) {
      return c.json({ error: 'Provide between 1 and 25 round themes.' }, 400);
    }
    for (const rawRound of input.rounds) {
      if (!rawRound || typeof rawRound !== 'object') {
        return c.json({ error: 'Each round must include a theme.' }, 400);
      }
      const rObj = rawRound as Record<string, unknown>;
      const prompt = typeof rObj.prompt === 'string' ? rObj.prompt.trim().slice(0, 120) : '';
      if (prompt.length < 2) {
        return c.json({ error: 'Every round theme must be at least 2 characters.' }, 400);
      }
      const roundDescription =
        typeof rObj.description === 'string' ? rObj.description.trim().slice(0, 400) : '';
      initialRounds.push({ prompt, description: roundDescription });
    }
  }

  let inviteCode = generateInviteCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const clash = await c.env.DB.prepare('SELECT id FROM leagues WHERE invite_code = ?')
      .bind(inviteCode)
      .first();
    if (!clash) break;
    inviteCode = generateInviteCode();
  }

  const id = generateId();
  const nowDate = new Date();
  const now = nowDate.toISOString();

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leagues (
        id, name, description, invite_code, host_user_id,
        songs_per_round, points_per_round, max_points_per_song,
        downvotes_per_round, max_downvotes_per_song, require_all_downvotes,
        deadline_mode, submission_duration_hours, voting_duration_hours,
        break_between_rounds_hours, accent_theme, group_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      name,
      description,
      inviteCode,
      user.id,
      songsPerRound,
      pointsPerRound,
      maxPointsPerSong,
      downvotesPerRound,
      maxDownvotesPerSong,
      requireAllDownvotes,
      deadlineMode,
      submissionDurationHours,
      votingDurationHours,
      breakBetweenRoundsHours,
      accentTheme,
      groupId,
      now
    ),
    c.env.DB.prepare(
      'INSERT INTO league_members (league_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
    ).bind(id, user.id, 'host', now),
  ];

  for (const gm of groupMembersToInvite) {
    if (gm.user_id === user.id) continue;
    statements.push(
      c.env.DB.prepare(
        'INSERT OR IGNORE INTO league_members (league_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
      ).bind(id, gm.user_id, 'member', now)
    );
  }

  const isFutureKickoff = Boolean(parsedStart && parsedStart.getTime() > nowDate.getTime());
  const scheduleStartDate = parsedStart ?? nowDate;
  const scheduleChain = computeRoundScheduleChain(
    {
      submission_duration_hours: submissionDurationHours,
      voting_duration_hours: votingDurationHours,
      break_between_rounds_hours: breakBetweenRoundsHours,
    },
    scheduleStartDate,
    initialRounds.length
  );

  for (let i = 0; i < initialRounds.length; i++) {
    const r = initialRounds[i];
    const isFirst = i === 0;
    const roundStatus = isFirst && !isFutureKickoff ? 'SUBMITTING' : 'DRAFT';
    const window = scheduleChain[i];

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO rounds (
          id, league_id, round_number, prompt, description, status,
          opens_at, submission_deadline, voting_deadline, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        generateId(),
        id,
        i + 1,
        r.prompt,
        r.description,
        roundStatus,
        window.opensAt,
        window.submissionDeadline,
        window.votingDeadline,
        now,
        now
      )
    );
  }

  await c.env.DB.batch(statements);

  const created = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(id)
    .first<LeagueRow>();

  return c.json(
    {
      league: serializeLeague(created!, 'host', {
        groupName: groupRow?.name ?? null,
        isCompleted: false,
      }),
    },
    201
  );
});

leagues.post('/join', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawCode = (body as Record<string, unknown>).inviteCode;
  const inviteCode = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (!inviteCode) {
    return c.json({ error: 'Enter an invite code to join.' }, 400);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE invite_code = ?')
    .bind(inviteCode)
    .first<LeagueRow>();

  if (!league) {
    return c.json({ error: 'No league matched that invite code.' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
  )
    .bind(league.id, user.id)
    .first<{ role: string }>();

  if (existing) {
    return c.json({ league: serializeLeague(league, existing.role), alreadyMember: true });
  }

  await c.env.DB.prepare(
    'INSERT INTO league_members (league_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
  )
    .bind(league.id, user.id, 'member', new Date().toISOString())
    .run();

  return c.json({ league: serializeLeague(league, 'member'), alreadyMember: false });
});

leagues.get('/:id', async (c) => {
  const user = getAuthUser(c);
  const leagueId = c.req.param('id');

  const membership = await c.env.DB.prepare(
    'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
  )
    .bind(leagueId, user.id)
    .first<{ role: string }>();

  if (!membership) {
    return c.json({ error: 'League not found or access denied.' }, 404);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(leagueId)
    .first<LeagueRow>();
  if (!league) {
    return c.json({ error: 'League not found.' }, 404);
  }

  const membersRes = await c.env.DB.prepare(
    `SELECT lm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
     FROM league_members lm
     JOIN users u ON u.id = lm.user_id
     WHERE lm.league_id = ?
     ORDER BY CASE WHEN lm.role = 'host' THEN 0 ELSE 1 END, lm.joined_at ASC`
  )
    .bind(leagueId)
    .all<LeagueMemberRow>();
  const members = membersRes.results ?? [];

  const roundsRes = await c.env.DB.prepare(
    'SELECT * FROM rounds WHERE league_id = ? ORDER BY round_number DESC'
  )
    .bind(leagueId)
    .all<RoundRow>();
  const rawRounds = roundsRes.results ?? [];
  const roundsAsc: RoundRow[] = [];
  for (const r of [...rawRounds].reverse()) {
    if (r.status === 'SUBMITTING' || r.status === 'VOTING' || (r.status === 'DRAFT' && r.opens_at)) {
      roundsAsc.push(await syncRoundDeadline(c.env.DB, r, league));
    } else {
      roundsAsc.push(r);
    }
  }
  const rounds = roundsAsc.reverse();

  const roundSummaries = await Promise.all(
    rounds.map(async (r) => {
      const subRes = await c.env.DB.prepare(
        'SELECT DISTINCT user_id FROM submissions WHERE round_id = ?'
      )
        .bind(r.id)
        .all<{ user_id: string }>();
      const subUsers = new Set((subRes.results ?? []).map((s) => s.user_id));

      const voteRes = await c.env.DB.prepare(
        'SELECT voter_user_id FROM vote_receipts WHERE round_id = ?'
      )
        .bind(r.id)
        .all<{ voter_user_id: string }>();
      const voteUsers = new Set((voteRes.results ?? []).map((v) => v.voter_user_id));

      return {
        id: r.id,
        leagueId: r.league_id,
        roundNumber: r.round_number,
        prompt: r.prompt,
        description: r.description,
        status: r.status,
        opensAt: r.opens_at ?? null,
        submissionDeadline: r.submission_deadline,
        votingDeadline: r.voting_deadline,
        spotifyPlaylistId: r.spotify_playlist_id,
        spotifyPlaylistUrl: r.spotify_playlist_url,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        submittedCount: subUsers.size,
        votedCount: voteUsers.size,
        userHasSubmitted: subUsers.has(user.id),
        userHasVoted: voteUsers.has(user.id),
      };
    })
  );

  const isCompleted = rounds.length > 0 && rounds.every((r) => r.status === 'RESULTS');
  let refreshedLeague = league;
  if (isCompleted && !league.completed_at) {
    await syncLeagueCompletionAndRelationships(c.env.DB, leagueId);
    const reloaded = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
      .bind(leagueId)
      .first<LeagueRow>();
    if (reloaded) refreshedLeague = reloaded;
  }

  let groupInfo: { id: string; name: string; inviteCode: string } | null = null;
  if (refreshedLeague.group_id) {
    const gRow = await c.env.DB.prepare('SELECT id, name, invite_code FROM groups WHERE id = ?')
      .bind(refreshedLeague.group_id)
      .first<{ id: string; name: string; invite_code: string }>();
    if (gRow) {
      groupInfo = { id: gRow.id, name: gRow.name, inviteCode: gRow.invite_code };
    }
  }

  // Only completed rounds feed the Season Leaderboard
  const completedIds = rounds.filter((r) => r.status === 'RESULTS').map((r) => r.id);
  let completedSubs: SubmissionRow[] = [];
  let completedVotes: VoteRow[] = [];

  if (completedIds.length > 0) {
    const placeholders = completedIds.map(() => '?').join(',');
    const subsRes = await c.env.DB.prepare(
      `SELECT * FROM submissions WHERE round_id IN (${placeholders})`
    )
      .bind(...completedIds)
      .all<SubmissionRow>();
    completedSubs = subsRes.results ?? [];

    const votesRes = await c.env.DB.prepare(
      `SELECT * FROM votes WHERE round_id IN (${placeholders})`
    )
      .bind(...completedIds)
      .all<VoteRow>();
    completedVotes = votesRes.results ?? [];
  }

  const leaderboard = computeLeagueLeaderboard(rounds, completedSubs, completedVotes, members);

  const [thisLeagueRel, allTimeRel] = await Promise.all([
    getLeagueRelationshipsFromDb(c.env.DB, leagueId, user.id),
    getUserRelationshipsFromDb(
      c.env.DB,
      user.id,
      members.map((m) => m.user_id)
    ),
  ]);

  return c.json({
    league: serializeLeague(refreshedLeague, membership.role, {
      groupName: groupInfo?.name ?? null,
      isCompleted,
    }),
    group: groupInfo,
    isCompleted,
    completedAt: isCompleted ? refreshedLeague.completed_at ?? null : null,
    members: members.map((m) => ({
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
      role: m.role,
      joinedAt: m.joined_at,
    })),
    rounds: roundSummaries,
    leaderboard,
    myRelationships: {
      thisLeague: thisLeagueRel,
      allTime: allTimeRel.leaguesCount > 0 ? allTimeRel : null,
    },
  });
});

leagues.patch('/:id', async (c) => {
  const user = getAuthUser(c);
  const leagueId = c.req.param('id');

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(leagueId)
    .first<LeagueRow>();
  if (!league) {
    return c.json({ error: 'League not found.' }, 404);
  }
  if (league.host_user_id !== user.id) {
    return c.json({ error: 'Only the league host can update league settings.' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }
  const input = body as Record<string, unknown>;

  const name =
    typeof input.name === 'string' && input.name.trim().length >= 2
      ? input.name.trim().slice(0, 60)
      : league.name;
  const description =
    typeof input.description === 'string'
      ? input.description.trim().slice(0, 280)
      : league.description;
  const songsPerRound =
    input.songsPerRound !== undefined
      ? clampInt(input.songsPerRound, league.songs_per_round, 1, 3)
      : league.songs_per_round;
  const pointsPerRound =
    input.pointsPerRound !== undefined
      ? clampInt(input.pointsPerRound, league.points_per_round, 1, 50)
      : league.points_per_round;
  const maxPointsPerSong =
    input.maxPointsPerSong !== undefined
      ? clampInt(input.maxPointsPerSong, league.max_points_per_song, 1, pointsPerRound)
      : Math.min(league.max_points_per_song, pointsPerRound);
  const downvotesPerRound =
    input.downvotesPerRound !== undefined
      ? clampInt(input.downvotesPerRound, league.downvotes_per_round, 0, 20)
      : league.downvotes_per_round;
  const maxDownvotesPerSong =
    input.maxDownvotesPerSong !== undefined
      ? clampInt(
          input.maxDownvotesPerSong,
          league.max_downvotes_per_song ?? 1,
          1,
          Math.max(1, downvotesPerRound)
        )
      : Math.min(league.max_downvotes_per_song ?? 1, Math.max(1, downvotesPerRound));
  const requireAllDownvotes =
    input.requireAllDownvotes !== undefined
      ? input.requireAllDownvotes
        ? 1
        : 0
      : league.require_all_downvotes ?? 0;
  const deadlineMode: PacingMode =
    input.deadlineMode !== undefined
      ? normalizePacingMode(input.deadlineMode)
      : normalizePacingMode(league.deadline_mode);
  const submissionDurationHours =
    input.submissionDurationHours !== undefined
      ? clampInt(input.submissionDurationHours, league.submission_duration_hours ?? 72, 1, 336)
      : league.submission_duration_hours ?? 72;
  const votingDurationHours =
    input.votingDurationHours !== undefined
      ? clampInt(input.votingDurationHours, league.voting_duration_hours ?? 96, 1, 336)
      : league.voting_duration_hours ?? 96;
  const breakBetweenRoundsHours =
    input.breakBetweenRoundsHours !== undefined
      ? clampInt(
          input.breakBetweenRoundsHours,
          league.break_between_rounds_hours ?? 0,
          0,
          168
        )
      : league.break_between_rounds_hours ?? 0;
  const accentTheme =
    typeof input.accentTheme === 'string' && VALID_THEMES.has(input.accentTheme)
      ? input.accentTheme
      : league.accent_theme;

  const scheduleApplyScope: ScheduleApplyScope =
    input.scheduleApplyScope === 'current' || input.scheduleApplyScope === 'all'
      ? input.scheduleApplyScope
      : 'upcoming';

  const scheduleChanged =
    input.deadlineMode !== undefined ||
    input.submissionDurationHours !== undefined ||
    input.votingDurationHours !== undefined ||
    input.breakBetweenRoundsHours !== undefined;

  await c.env.DB.prepare(
    `UPDATE leagues
     SET name = ?, description = ?, songs_per_round = ?, points_per_round = ?,
         max_points_per_song = ?, downvotes_per_round = ?, max_downvotes_per_song = ?,
         require_all_downvotes = ?, deadline_mode = ?, submission_duration_hours = ?,
         voting_duration_hours = ?, break_between_rounds_hours = ?, accent_theme = ?
     WHERE id = ?`
  )
    .bind(
      name,
      description,
      songsPerRound,
      pointsPerRound,
      maxPointsPerSong,
      downvotesPerRound,
      maxDownvotesPerSong,
      requireAllDownvotes,
      deadlineMode,
      submissionDurationHours,
      votingDurationHours,
      breakBetweenRoundsHours,
      accentTheme,
      leagueId
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(leagueId)
    .first<LeagueRow>();

  if (updated && scheduleChanged) {
    await applyScheduleUpdate(c.env.DB, leagueId, updated, scheduleApplyScope);
  }

  return c.json({ league: serializeLeague(updated!, 'host') });
});

export default leagues;
