import { Hono } from 'hono';
import { generateId, generateInviteCode } from '../lib/crypto';
import { syncRoundDeadline } from '../lib/deadlines';
import {
  computeLeaguePairMetrics,
  fromLeaguePairStatRows,
  getUserRelationshipsFromDb,
  summarizeUserRelationships,
  syncLeagueCompletionAndRelationships,
  type PairMetricAccumulator,
  type UserIdentityMeta,
} from '../lib/relationships';
import { computeLeagueLeaderboard } from '../lib/scoring';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type {
  AppVariables,
  Env,
  GroupMemberRow,
  GroupRow,
  LeagueMemberRow,
  LeaguePairStatRow,
  LeagueRow,
  RoundRow,
  SubmissionRow,
  VoteReceiptRow,
  VoteRow,
} from '../types';

const groups = new Hono<{ Bindings: Env; Variables: AppVariables }>();

groups.use('*', requireAuth);

const VALID_THEMES = new Set(['aurora', 'rose', 'violet', 'sky']);

function serializeGroup(row: GroupRow, role: string) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    inviteCode: row.invite_code,
    createdByUserId: row.created_by_user_id,
    role,
    accentTheme: row.accent_theme,
    createdAt: row.created_at,
  };
}

groups.get('/', async (c) => {
  const user = getAuthUser(c);

  const memberGroups = await c.env.DB.prepare(
    `SELECT g.*, gm.role
     FROM groups g
     JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.user_id = ?
     ORDER BY g.created_at DESC`
  )
    .bind(user.id)
    .all<GroupRow & { role: string }>();

  const rows = memberGroups.results ?? [];
  if (rows.length === 0) {
    return c.json({ groups: [] });
  }

  const list = await Promise.all(
    rows.map(async (group) => {
      const [membersRes, leaguesRes] = await Promise.all([
        c.env.DB.prepare(
          `SELECT gm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
           FROM group_members gm
           JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ?
           ORDER BY CASE WHEN gm.role = 'admin' THEN 0 ELSE 1 END, gm.joined_at ASC`
        )
          .bind(group.id)
          .all<GroupMemberRow>(),
        c.env.DB.prepare('SELECT id, completed_at FROM leagues WHERE group_id = ?')
          .bind(group.id)
          .all<{ id: string; completed_at: string | null }>(),
      ]);

      const members = membersRes.results ?? [];
      const groupLeagues = leaguesRes.results ?? [];
      const completedLeagueCount = groupLeagues.filter((l) => Boolean(l.completed_at)).length;

      return {
        ...serializeGroup(group, group.role),
        memberCount: members.length,
        membersPreview: members.slice(0, 6).map((m) => ({
          userId: m.user_id,
          username: m.username ?? 'player',
          displayName: m.display_name ?? 'Player',
          avatarHue: m.avatar_hue ?? 220,
          avatarUrl: m.avatar_url ?? null,
          role: m.role,
        })),
        leagueCount: groupLeagues.length,
        activeLeagueCount: groupLeagues.length - completedLeagueCount,
        completedLeagueCount,
      };
    })
  );

  return c.json({ groups: list });
});

groups.post('/', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const input = body as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (name.length < 2) {
    return c.json({ error: 'Group name must be at least 2 characters.' }, 400);
  }

  const description =
    typeof input.description === 'string' ? input.description.trim().slice(0, 280) : '';
  const accentTheme =
    typeof input.accentTheme === 'string' && VALID_THEMES.has(input.accentTheme)
      ? input.accentTheme
      : 'aurora';
  const fromLeagueId =
    typeof input.fromLeagueId === 'string' && input.fromLeagueId.trim()
      ? input.fromLeagueId.trim()
      : null;

  let seedMembers: Array<{ user_id: string }> = [{ user_id: user.id }];
  let sourceLeague: LeagueRow | null = null;

  if (fromLeagueId) {
    const memberCheck = await c.env.DB.prepare(
      'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
    )
      .bind(fromLeagueId, user.id)
      .first<{ role: string }>();

    if (!memberCheck) {
      return c.json({ error: 'You are not a member of that league.' }, 403);
    }

    sourceLeague = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
      .bind(fromLeagueId)
      .first<LeagueRow>();

    const leagueMembersRes = await c.env.DB.prepare(
      'SELECT user_id FROM league_members WHERE league_id = ?'
    )
      .bind(fromLeagueId)
      .all<{ user_id: string }>();

    const rows = leagueMembersRes.results ?? [];
    if (rows.length > 0) {
      seedMembers = rows;
    }
  }

  let inviteCode = generateInviteCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const clash = await c.env.DB.prepare('SELECT id FROM groups WHERE invite_code = ?')
      .bind(inviteCode)
      .first();
    if (!clash) break;
    inviteCode = generateInviteCode();
  }

  const id = generateId();
  const now = new Date().toISOString();

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO groups (
        id, name, description, invite_code, created_by_user_id, accent_theme, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, name, description, inviteCode, user.id, accentTheme, now),
  ];

  const seenUsers = new Set<string>();
  for (const m of seedMembers) {
    if (seenUsers.has(m.user_id)) continue;
    seenUsers.add(m.user_id);
    statements.push(
      c.env.DB.prepare(
        'INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
      ).bind(id, m.user_id, m.user_id === user.id ? 'admin' : 'member', now)
    );
  }

  if (sourceLeague && !sourceLeague.group_id && sourceLeague.host_user_id === user.id) {
    statements.push(
      c.env.DB.prepare('UPDATE leagues SET group_id = ? WHERE id = ?').bind(id, sourceLeague.id)
    );
  }

  await c.env.DB.batch(statements);

  const created = await c.env.DB.prepare('SELECT * FROM groups WHERE id = ?')
    .bind(id)
    .first<GroupRow>();

  return c.json({ group: serializeGroup(created!, 'admin') }, 201);
});

groups.post('/join', async (c) => {
  const user = getAuthUser(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawCode = (body as Record<string, unknown>).inviteCode;
  const inviteCode = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (!inviteCode) {
    return c.json({ error: 'Enter a group invite code to join.' }, 400);
  }

  const group = await c.env.DB.prepare('SELECT * FROM groups WHERE invite_code = ?')
    .bind(inviteCode)
    .first<GroupRow>();

  if (!group) {
    return c.json({ error: 'No group matched that invite code.' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT role FROM group_members WHERE group_id = ? AND user_id = ?'
  )
    .bind(group.id, user.id)
    .first<{ role: string }>();

  if (existing) {
    return c.json({ group: serializeGroup(group, existing.role), alreadyMember: true });
  }

  await c.env.DB.prepare(
    'INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
  )
    .bind(group.id, user.id, 'member', new Date().toISOString())
    .run();

  return c.json({ group: serializeGroup(group, 'member'), alreadyMember: false });
});

groups.patch('/:groupId', async (c) => {
  const user = getAuthUser(c);
  const groupId = c.req.param('groupId');

  const group = await c.env.DB.prepare('SELECT * FROM groups WHERE id = ?')
    .bind(groupId)
    .first<GroupRow>();
  if (!group) {
    return c.json({ error: 'Group not found.' }, 404);
  }

  const membership = await c.env.DB.prepare(
    'SELECT role FROM group_members WHERE group_id = ? AND user_id = ?'
  )
    .bind(groupId, user.id)
    .first<{ role: string }>();
  if (!membership || membership.role !== 'admin') {
    return c.json({ error: 'Only group admins can update group settings.' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }
  const input = body as Record<string, unknown>;

  const name =
    typeof input.name === 'string' && input.name.trim().length >= 2
      ? input.name.trim().slice(0, 60)
      : group.name;
  const description =
    typeof input.description === 'string'
      ? input.description.trim().slice(0, 280)
      : group.description;

  await c.env.DB.prepare('UPDATE groups SET name = ?, description = ? WHERE id = ?')
    .bind(name, description, groupId)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM groups WHERE id = ?')
    .bind(groupId)
    .first<GroupRow>();

  return c.json({ group: serializeGroup(updated!, membership.role) });
});

groups.get('/:groupId', async (c) => {
  const user = getAuthUser(c);
  const groupId = c.req.param('groupId');

  const membership = await c.env.DB.prepare(
    'SELECT role FROM group_members WHERE group_id = ? AND user_id = ?'
  )
    .bind(groupId, user.id)
    .first<{ role: string }>();
  if (!membership) {
    return c.json({ error: 'Group not found or access denied.' }, 404);
  }

  const group = await c.env.DB.prepare('SELECT * FROM groups WHERE id = ?')
    .bind(groupId)
    .first<GroupRow>();
  if (!group) {
    return c.json({ error: 'Group not found.' }, 404);
  }

  const [membersRes, leaguesRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT gm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY CASE WHEN gm.role = 'admin' THEN 0 ELSE 1 END, gm.joined_at ASC`
    )
      .bind(groupId)
      .all<GroupMemberRow>(),
    c.env.DB.prepare('SELECT * FROM leagues WHERE group_id = ? ORDER BY created_at DESC')
      .bind(groupId)
      .all<LeagueRow>(),
  ]);

  const members = membersRes.results ?? [];
  const rawLeagues = leaguesRes.results ?? [];

  const usersById = new Map<string, UserIdentityMeta>();
  for (const m of members) {
    usersById.set(m.user_id, {
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
    });
  }

  interface AggregatedPlayerStats {
    userId: string;
    username: string;
    displayName: string;
    avatarHue: number;
    avatarUrl: string | null;
    totalPoints: number;
    totalVoters: number;
    downvotesReceived: number;
    downvotesGiven: number;
    leagueWins: number;
    roundWins: number;
    roundsPlayed: number;
    leaguesPlayed: number;
    bestTrack: {
      trackName: string;
      artistNames: string;
      points: number;
      leagueName: string;
    } | null;
  }

  const playerStats = new Map<string, AggregatedPlayerStats>();
  for (const m of members) {
    playerStats.set(m.user_id, {
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
      totalPoints: 0,
      totalVoters: 0,
      downvotesReceived: 0,
      downvotesGiven: 0,
      leagueWins: 0,
      roundWins: 0,
      roundsPlayed: 0,
      leaguesPlayed: 0,
      bestTrack: null,
    });
  }

  const ensurePlayerStat = (info: {
    userId: string;
    username: string;
    displayName: string;
    avatarHue: number;
    avatarUrl: string | null;
  }): AggregatedPlayerStats => {
    let entry = playerStats.get(info.userId);
    if (!entry) {
      entry = {
        ...info,
        totalPoints: 0,
        totalVoters: 0,
        downvotesReceived: 0,
        downvotesGiven: 0,
        leagueWins: 0,
        roundWins: 0,
        roundsPlayed: 0,
        leaguesPlayed: 0,
        bestTrack: null,
      };
      playerStats.set(info.userId, entry);
      usersById.set(info.userId, info);
    }
    return entry;
  };

  const inGroupPairAccumulators = new Map<string, PairMetricAccumulator>();
  const addPairStats = (items: PairMetricAccumulator[]) => {
    for (const item of items) {
      const key = `${item.userId}->${item.otherUserId}`;
      const existing = inGroupPairAccumulators.get(key);
      if (!existing) {
        inGroupPairAccumulators.set(key, { ...item, leaguesTogether: 1 });
      } else {
        existing.leaguesTogether = (existing.leaguesTogether ?? 1) + 1;
        existing.pointsGiven += item.pointsGiven;
        existing.upvotesGiven += item.upvotesGiven;
        existing.downvotesGiven += item.downvotesGiven;
        existing.roundsScored += item.roundsScored;
        existing.sharedTracks += item.sharedTracks;
        existing.sumX += item.sumX;
        existing.sumY += item.sumY;
        existing.sumX2 += item.sumX2;
        existing.sumY2 += item.sumY2;
        existing.sumXY += item.sumXY;
      }
    }
  };

  const leagueCards = [];
  let completedLeaguesCount = 0;
  let completedRoundsCount = 0;

  for (const league of rawLeagues) {
    const [leagueMembersRes, rawRoundsRes] = await Promise.all([
      c.env.DB.prepare(
        `SELECT lm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
         FROM league_members lm
         JOIN users u ON u.id = lm.user_id
         WHERE lm.league_id = ?
         ORDER BY CASE WHEN lm.role = 'host' THEN 0 ELSE 1 END, lm.joined_at ASC`
      )
        .bind(league.id)
        .all<LeagueMemberRow>(),
      c.env.DB.prepare('SELECT * FROM rounds WHERE league_id = ? ORDER BY round_number DESC')
        .bind(league.id)
        .all<RoundRow>(),
    ]);

    const leagueMembers = leagueMembersRes.results ?? [];
    for (const lm of leagueMembers) {
      ensurePlayerStat({
        userId: lm.user_id,
        username: lm.username ?? 'player',
        displayName: lm.display_name ?? 'Player',
        avatarHue: lm.avatar_hue ?? 220,
        avatarUrl: lm.avatar_url ?? null,
      });
    }

    const rawRounds = rawRoundsRes.results ?? [];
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
    if (isCompleted && !league.completed_at) {
      await syncLeagueCompletionAndRelationships(c.env.DB, league.id);
    }

    const completedRounds = rounds.filter((r) => r.status === 'RESULTS');
    completedRoundsCount += completedRounds.length;
    if (isCompleted) completedLeaguesCount += 1;

    const completedIds = completedRounds.map((r) => r.id);
    let completedSubs: SubmissionRow[] = [];
    let completedVotes: VoteRow[] = [];
    let completedReceipts: VoteReceiptRow[] = [];

    if (completedIds.length > 0) {
      const ph = completedIds.map(() => '?').join(',');
      const [subsRes, votesRes, receiptsRes] = await Promise.all([
        c.env.DB.prepare(`SELECT * FROM submissions WHERE round_id IN (${ph})`)
          .bind(...completedIds)
          .all<SubmissionRow>(),
        c.env.DB.prepare(`SELECT * FROM votes WHERE round_id IN (${ph})`)
          .bind(...completedIds)
          .all<VoteRow>(),
        c.env.DB.prepare(`SELECT * FROM vote_receipts WHERE round_id IN (${ph})`)
          .bind(...completedIds)
          .all<VoteReceiptRow>(),
      ]);
      completedSubs = subsRes.results ?? [];
      completedVotes = votesRes.results ?? [];
      completedReceipts = receiptsRes.results ?? [];

      const { standings } = computeLeagueLeaderboard(
        rounds,
        completedSubs,
        completedVotes,
        leagueMembers
      );
      const anyVotes = completedVotes.length > 0;

      for (const s of standings) {
        const ps = ensurePlayerStat({
          userId: s.userId,
          username: s.username,
          displayName: s.displayName,
          avatarHue: s.avatarHue,
          avatarUrl: s.avatarUrl,
        });
        if (s.roundsParticipated > 0) {
          ps.leaguesPlayed += 1;
        }
        ps.totalPoints += s.totalPoints;
        ps.totalVoters += s.totalVoters;
        ps.downvotesReceived += s.downvotesReceived;
        ps.downvotesGiven += s.downvotesGiven;
        ps.roundWins += s.roundWins;
        ps.roundsPlayed += s.roundsParticipated;

        if (isCompleted && anyVotes && s.rank === 1) {
          ps.leagueWins += 1;
        }

        if (s.bestTrack && (!ps.bestTrack || s.bestTrack.points > ps.bestTrack.points)) {
          ps.bestTrack = {
            trackName: s.bestTrack.trackName,
            artistNames: s.bestTrack.artistNames,
            points: s.bestTrack.points,
            leagueName: league.name,
          };
        }
      }

      if (isCompleted) {
        const storedPairs = await c.env.DB.prepare(
          'SELECT * FROM league_pair_stats WHERE league_id = ?'
        )
          .bind(league.id)
          .all<LeaguePairStatRow>();
        const rows = storedPairs.results ?? [];
        if (rows.length > 0) {
          addPairStats(fromLeaguePairStatRows(rows));
        } else {
          addPairStats(
            computeLeaguePairMetrics(
              rounds,
              completedSubs,
              completedVotes,
              completedReceipts,
              leagueMembers
            )
          );
        }
      } else {
        addPairStats(
          computeLeaguePairMetrics(
            completedRounds,
            completedSubs,
            completedVotes,
            completedReceipts,
            leagueMembers
          )
        );
      }
    }

    const activeRoundRow =
      rounds.find((r) => r.status === 'VOTING' || r.status === 'SUBMITTING') ??
      rounds.find((r) => r.status === 'RESULTS') ??
      [...rounds].reverse().find((r) => r.status === 'DRAFT') ??
      null;

    const viewerMember = leagueMembers.find((m) => m.user_id === user.id);

    leagueCards.push({
      id: league.id,
      name: league.name,
      description: league.description,
      inviteCode: league.invite_code,
      role: viewerMember?.role ?? 'member',
      isCompleted,
      completedAt: isCompleted ? league.completed_at ?? new Date().toISOString() : null,
      totalRounds: rounds.length,
      completedRounds: completedRounds.length,
      memberCount: leagueMembers.length,
      activeRound: activeRoundRow
        ? {
            id: activeRoundRow.id,
            roundNumber: activeRoundRow.round_number,
            prompt: activeRoundRow.prompt,
            status: activeRoundRow.status,
          }
        : null,
      createdAt: league.created_at,
    });
  }

  // Rank group standings with Music League rule (totalPoints DESC, totalVoters DESC)
  const standingsList = Array.from(playerStats.values()).sort(
    (a, b) =>
      b.totalPoints - a.totalPoints ||
      b.totalVoters - a.totalVoters ||
      a.displayName.localeCompare(b.displayName)
  );

  const standings = standingsList.map((entry, idx) => ({
    rank: idx + 1,
    isTied: false,
    ...entry,
  }));

  for (let i = 1; i < standings.length; i++) {
    const prev = standings[i - 1];
    const cur = standings[i];
    if (prev.totalPoints === cur.totalPoints && prev.totalVoters === cur.totalVoters) {
      cur.rank = prev.rank;
    }
  }
  for (const s of standings) {
    if (standings.some((o) => o !== s && o.rank === s.rank)) {
      s.isTied = true;
    }
  }

  const pickLeader = <K extends keyof AggregatedPlayerStats>(
    list: typeof standings,
    metric: (s: AggregatedPlayerStats) => number
  ) => {
    const eligible = list.filter((s) => metric(s) > 0);
    if (eligible.length === 0) return null;
    eligible.sort(
      (a, b) => metric(b) - metric(a) || b.totalPoints - a.totalPoints || a.displayName.localeCompare(b.displayName)
    );
    const top = eligible[0];
    const topVal = metric(top);
    const tiedCount = eligible.filter((s) => metric(s) === topVal).length;
    return {
      userId: top.userId,
      displayName: top.displayName,
      username: top.username,
      avatarHue: top.avatarHue,
      avatarUrl: top.avatarUrl,
      value: topVal,
      tiedCount,
    };
  };

  const highlights = {
    mostPoints: pickLeader(standings, (s) => s.totalPoints),
    mostLeagueVictories: pickLeader(standings, (s) => s.leagueWins),
    mostRoundVictories: pickLeader(standings, (s) => s.roundWins),
    mostDownvotesReceived: pickLeader(standings, (s) => s.downvotesReceived),
    mostDownvotesGiven: pickLeader(standings, (s) => s.downvotesGiven),
  };

  const inGroupRelationships = summarizeUserRelationships(
    user.id,
    Array.from(inGroupPairAccumulators.values()),
    usersById,
    completedLeaguesCount
  );

  const groupMemberIds = Array.from(playerStats.keys());
  const allTimeWithGroup = await getUserRelationshipsFromDb(c.env.DB, user.id, groupMemberIds);

  return c.json({
    group: serializeGroup(group, membership.role),
    summary: {
      totalLeagues: leagueCards.length,
      completedLeagues: completedLeaguesCount,
      completedRounds: completedRoundsCount,
    },
    members: members.map((m) => ({
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
      role: m.role,
      joinedAt: m.joined_at,
    })),
    highlights,
    standings,
    leagues: leagueCards,
    myRelationships: {
      inGroup: inGroupRelationships,
      allTimeWithGroup,
    },
  });
});

export default groups;
