import type {
  LeagueMemberRow,
  LeaguePairStatRow,
  RoundRow,
  SubmissionRow,
  VoteReceiptRow,
  VoteRow,
} from '../types';

export interface PairMetricAccumulator {
  userId: string;
  otherUserId: string;
  leaguesTogether?: number;
  pointsGiven: number;
  upvotesGiven: number;
  downvotesGiven: number;
  roundsScored: number;
  sharedTracks: number;
  sumX: number;
  sumY: number;
  sumX2: number;
  sumY2: number;
  sumXY: number;
}

export interface AffinityPersonSummary {
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl: string | null;
  points: number;
  upvotes: number;
  downvotes: number;
  roundsScored: number;
  avgPointsPerRound: number;
  leaguesTogether: number;
}

export interface VotingAlignmentSummary {
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl: string | null;
  correlation: number;
  similarityPct: number;
  sharedTracks: number;
  leaguesTogether: number;
}

export interface UserRelationshipSummary {
  viewerUserId: string;
  leaguesCount: number;
  biggestFan: AffinityPersonSummary | null;
  greatestCritic: AffinityPersonSummary | null;
  biggestFanOf: AffinityPersonSummary | null;
  greatestCriticOf: AffinityPersonSummary | null;
  topAlly: VotingAlignmentSummary | null;
  topEnemy: VotingAlignmentSummary | null;
  allies: VotingAlignmentSummary[];
  enemies: VotingAlignmentSummary[];
}

export interface UserIdentityMeta {
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl: string | null;
}

export function computePearson(stats: {
  sharedTracks: number;
  sumX: number;
  sumY: number;
  sumX2: number;
  sumY2: number;
  sumXY: number;
}): number | null {
  const n = stats.sharedTracks;
  if (n < 2) return null;
  const num = n * stats.sumXY - stats.sumX * stats.sumY;
  const varX = Math.max(0, n * stats.sumX2 - stats.sumX * stats.sumX);
  const varY = Math.max(0, n * stats.sumY2 - stats.sumY * stats.sumY);
  const den = Math.sqrt(varX * varY);
  if (den <= 1e-9) return null;
  const raw = num / den;
  return Math.max(-1, Math.min(1, raw));
}

export function computeLeaguePairMetrics(
  rounds: RoundRow[],
  submissions: SubmissionRow[],
  votes: VoteRow[],
  voteReceipts: VoteReceiptRow[],
  members: LeagueMemberRow[]
): PairMetricAccumulator[] {
  const completedRounds = rounds.filter((r) => r.status === 'RESULTS');
  if (completedRounds.length === 0 || members.length < 2) {
    return [];
  }

  const pairMap = new Map<string, PairMetricAccumulator>();
  const getOrInit = (u: string, v: string): PairMetricAccumulator => {
    const key = `${u}->${v}`;
    let cur = pairMap.get(key);
    if (!cur) {
      cur = {
        userId: u,
        otherUserId: v,
        leaguesTogether: 1,
        pointsGiven: 0,
        upvotesGiven: 0,
        downvotesGiven: 0,
        roundsScored: 0,
        sharedTracks: 0,
        sumX: 0,
        sumY: 0,
        sumX2: 0,
        sumY2: 0,
        sumXY: 0,
      };
      pairMap.set(key, cur);
    }
    return cur;
  };

  for (const round of completedRounds) {
    const roundSubs = submissions.filter((s) => s.round_id === round.id);
    if (roundSubs.length === 0) continue;

    const roundVotes = votes.filter((v) => v.round_id === round.id);
    const receipts = voteReceipts.filter((r) => r.round_id === round.id);

    const activeVoters = new Set<string>();
    for (const r of receipts) activeVoters.add(r.voter_user_id);
    for (const v of roundVotes) activeVoters.add(v.voter_user_id);
    if (activeVoters.size === 0) continue;

    const submitterUsers = new Set(roundSubs.map((s) => s.user_id));
    const voteLookup = new Map<string, number>(); // `${voterId}:${subId}` -> points
    for (const v of roundVotes) {
      voteLookup.set(`${v.voter_user_id}:${v.submission_id}`, v.points);
    }

    const memberIds = Array.from(new Set(members.map((m) => m.user_id)));

    for (const u of memberIds) {
      if (!activeVoters.has(u)) continue;

      for (const v of memberIds) {
        if (u === v) continue;
        const acc = getOrInit(u, v);

        // 1. Direct fan / critic affinity when u voted on a round where v submitted track(s)
        if (submitterUsers.has(v)) {
          acc.roundsScored += 1;
          for (const sub of roundSubs) {
            if (sub.user_id !== v) continue;
            const pts = voteLookup.get(`${u}:${sub.id}`) ?? 0;
            acc.pointsGiven += pts;
            if (pts > 0) acc.upvotesGiven += pts;
            if (pts < 0) acc.downvotesGiven += Math.abs(pts);
          }
        }

        // 2. Ally / enemy voting alignment when BOTH u and v voted on shared non-self tracks
        if (activeVoters.has(v)) {
          for (const sub of roundSubs) {
            if (sub.user_id === u || sub.user_id === v) continue;
            const x = voteLookup.get(`${u}:${sub.id}`) ?? 0;
            const y = voteLookup.get(`${v}:${sub.id}`) ?? 0;
            acc.sharedTracks += 1;
            acc.sumX += x;
            acc.sumY += y;
            acc.sumX2 += x * x;
            acc.sumY2 += y * y;
            acc.sumXY += x * y;
          }
        }
      }
    }
  }

  return Array.from(pairMap.values()).filter(
    (p) => p.roundsScored > 0 || p.sharedTracks > 0
  );
}

export function summarizeUserRelationships(
  viewerUserId: string,
  pairStats: PairMetricAccumulator[],
  usersById: Map<string, UserIdentityMeta>,
  fallbackLeaguesCount = 0
): UserRelationshipSummary {
  const incomingCandidates: AffinityPersonSummary[] = [];
  const outgoingCandidates: AffinityPersonSummary[] = [];
  const alignmentCandidates: VotingAlignmentSummary[] = [];
  let maxLeaguesTogether = fallbackLeaguesCount;

  const toIdentity = (uid: string): UserIdentityMeta =>
    usersById.get(uid) ?? {
      userId: uid,
      username: 'player',
      displayName: 'Player',
      avatarHue: 220,
      avatarUrl: null,
    };

  for (const row of pairStats) {
    if ((row.leaguesTogether ?? 0) > maxLeaguesTogether && (row.userId === viewerUserId || row.otherUserId === viewerUserId)) {
      maxLeaguesTogether = row.leaguesTogether ?? 0;
    }

    // Incoming: other player scoring viewer's submissions
    if (row.otherUserId === viewerUserId && row.userId !== viewerUserId && row.roundsScored > 0) {
      const person = toIdentity(row.userId);
      incomingCandidates.push({
        userId: person.userId,
        username: person.username,
        displayName: person.displayName,
        avatarHue: person.avatarHue,
        avatarUrl: person.avatarUrl,
        points: row.pointsGiven,
        upvotes: row.upvotesGiven,
        downvotes: row.downvotesGiven,
        roundsScored: row.roundsScored,
        avgPointsPerRound: Math.round((row.pointsGiven / row.roundsScored) * 10) / 10,
        leaguesTogether: row.leaguesTogether ?? 1,
      });
    }

    // Outgoing: viewer scoring other player's submissions
    if (row.userId === viewerUserId && row.otherUserId !== viewerUserId && row.roundsScored > 0) {
      const person = toIdentity(row.otherUserId);
      outgoingCandidates.push({
        userId: person.userId,
        username: person.username,
        displayName: person.displayName,
        avatarHue: person.avatarHue,
        avatarUrl: person.avatarUrl,
        points: row.pointsGiven,
        upvotes: row.upvotesGiven,
        downvotes: row.downvotesGiven,
        roundsScored: row.roundsScored,
        avgPointsPerRound: Math.round((row.pointsGiven / row.roundsScored) * 10) / 10,
        leaguesTogether: row.leaguesTogether ?? 1,
      });

      const r = computePearson(row);
      if (r !== null) {
        const roundedR = Math.round(r * 100) / 100;
        const similarityPct = Math.round(((r + 1) / 2) * 100);
        alignmentCandidates.push({
          userId: person.userId,
          username: person.username,
          displayName: person.displayName,
          avatarHue: person.avatarHue,
          avatarUrl: person.avatarUrl,
          correlation: roundedR,
          similarityPct,
          sharedTracks: row.sharedTracks,
          leaguesTogether: row.leaguesTogether ?? 1,
        });
      }
    }
  }

  const sortFan = (a: AffinityPersonSummary, b: AffinityPersonSummary) =>
    b.points - a.points ||
    b.avgPointsPerRound - a.avgPointsPerRound ||
    b.upvotes - a.upvotes ||
    a.displayName.localeCompare(b.displayName);

  // Greatest Critic: the player whose NET points awarded (upvotes and downvotes summed
  // together) is the lowest. Downvotes only matter through the net total.
  const sortCritic = (a: AffinityPersonSummary, b: AffinityPersonSummary) =>
    a.points - b.points ||
    a.avgPointsPerRound - b.avgPointsPerRound ||
    a.displayName.localeCompare(b.displayName);

  const pickCritic = (
    candidates: AffinityPersonSummary[],
    fan: AffinityPersonSummary | null
  ): AffinityPersonSummary | null => {
    const sorted = [...candidates].sort(sortCritic);
    // Never label the same player as both Biggest Fan and Greatest Critic: the
    // lowest net scorer that isn't the fan wins.
    const critic = sorted.find((c) => !fan || c.userId !== fan.userId) ?? null;
    if (critic && fan && critic.points >= fan.points) {
      // Everyone awarded the same net total — no meaningful critic yet.
      return null;
    }
    return critic;
  };

  const incomingFans = [...incomingCandidates].filter((c) => c.points > 0).sort(sortFan);
  const biggestFan = incomingFans[0] ?? null;
  const greatestCritic = pickCritic(incomingCandidates, biggestFan);

  const outgoingFans = [...outgoingCandidates].filter((c) => c.points > 0).sort(sortFan);
  const biggestFanOf = outgoingFans[0] ?? null;
  const greatestCriticOf = pickCritic(outgoingCandidates, biggestFanOf);

  const allies = [...alignmentCandidates]
    .filter((a) => a.correlation > 0)
    .sort(
      (a, b) =>
        b.correlation - a.correlation ||
        b.sharedTracks - a.sharedTracks ||
        a.displayName.localeCompare(b.displayName)
    )
    .slice(0, 3);
  const topAlly = allies[0] ?? null;

  const enemies = [...alignmentCandidates]
    .filter((e) => (!topAlly || e.userId !== topAlly.userId) && e.correlation <= 0.15)
    .sort(
      (a, b) =>
        a.correlation - b.correlation ||
        b.sharedTracks - a.sharedTracks ||
        a.displayName.localeCompare(b.displayName)
    )
    .slice(0, 3);
  const topEnemy = enemies[0] ?? null;

  return {
    viewerUserId,
    leaguesCount: maxLeaguesTogether,
    biggestFan,
    greatestCritic,
    biggestFanOf,
    greatestCriticOf,
    topAlly,
    topEnemy,
    allies,
    enemies,
  };
}

export async function syncLeagueCompletionAndRelationships(
  db: D1Database,
  leagueId: string,
  now = new Date()
): Promise<{ isCompleted: boolean }> {
  const nowIso = now.toISOString();

  const roundsRes = await db
    .prepare('SELECT * FROM rounds WHERE league_id = ? ORDER BY round_number ASC')
    .bind(leagueId)
    .all<RoundRow>();
  const rounds = roundsRes.results ?? [];

  const membersRes = await db
    .prepare('SELECT * FROM league_members WHERE league_id = ?')
    .bind(leagueId)
    .all<LeagueMemberRow>();
  const members = membersRes.results ?? [];

  const existingPairUsersRes = await db
    .prepare('SELECT DISTINCT user_id, other_user_id FROM league_pair_stats WHERE league_id = ?')
    .bind(leagueId)
    .all<{ user_id: string; other_user_id: string }>();

  const affectedUsers = new Set<string>(members.map((m) => m.user_id));
  for (const row of existingPairUsersRes.results ?? []) {
    affectedUsers.add(row.user_id);
    affectedUsers.add(row.other_user_id);
  }

  const isCompleted = rounds.length > 0 && rounds.every((r) => r.status === 'RESULTS');

  if (!isCompleted) {
    await db.batch([
      db.prepare('UPDATE leagues SET completed_at = NULL WHERE id = ?').bind(leagueId),
      db.prepare('DELETE FROM league_pair_stats WHERE league_id = ?').bind(leagueId),
    ]);
  } else {
    await db
      .prepare('UPDATE leagues SET completed_at = COALESCE(completed_at, ?) WHERE id = ?')
      .bind(nowIso, leagueId)
      .run();

    const roundIds = rounds.map((r) => r.id);
    let submissions: SubmissionRow[] = [];
    let votes: VoteRow[] = [];
    let voteReceipts: VoteReceiptRow[] = [];

    if (roundIds.length > 0) {
      const ph = roundIds.map(() => '?').join(',');
      const [subsRes, votesRes, receiptsRes] = await Promise.all([
        db
          .prepare(`SELECT * FROM submissions WHERE round_id IN (${ph})`)
          .bind(...roundIds)
          .all<SubmissionRow>(),
        db
          .prepare(`SELECT * FROM votes WHERE round_id IN (${ph})`)
          .bind(...roundIds)
          .all<VoteRow>(),
        db
          .prepare(`SELECT * FROM vote_receipts WHERE round_id IN (${ph})`)
          .bind(...roundIds)
          .all<VoteReceiptRow>(),
      ]);
      submissions = subsRes.results ?? [];
      votes = votesRes.results ?? [];
      voteReceipts = receiptsRes.results ?? [];
    }

    const metrics = computeLeaguePairMetrics(rounds, submissions, votes, voteReceipts, members);
    const statements: D1PreparedStatement[] = [
      db.prepare('DELETE FROM league_pair_stats WHERE league_id = ?').bind(leagueId),
    ];

    for (const m of metrics) {
      statements.push(
        db
          .prepare(
            `INSERT INTO league_pair_stats (
              league_id, user_id, other_user_id,
              points_given, upvotes_given, downvotes_given, rounds_scored,
              shared_tracks, sum_x, sum_y, sum_x2, sum_y2, sum_xy, recorded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            leagueId,
            m.userId,
            m.otherUserId,
            m.pointsGiven,
            m.upvotesGiven,
            m.downvotesGiven,
            m.roundsScored,
            m.sharedTracks,
            m.sumX,
            m.sumY,
            m.sumX2,
            m.sumY2,
            m.sumXY,
            nowIso
          )
      );
    }

    await db.batch(statements);
  }

  await reaggregateUserRelationshipStats(db, Array.from(affectedUsers), nowIso);

  return { isCompleted };
}

export async function reaggregateUserRelationshipStats(
  db: D1Database,
  userIds: string[],
  nowIso = new Date().toISOString()
): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds));
  if (uniqueIds.length < 2) return;

  const ph = uniqueIds.map(() => '?').join(',');
  const aggRes = await db
    .prepare(
      `SELECT
         user_id,
         other_user_id,
         COUNT(DISTINCT league_id) AS leagues_together,
         SUM(points_given) AS points_given,
         SUM(upvotes_given) AS upvotes_given,
         SUM(downvotes_given) AS downvotes_given,
         SUM(rounds_scored) AS rounds_scored,
         SUM(shared_tracks) AS shared_tracks,
         SUM(sum_x) AS sum_x,
         SUM(sum_y) AS sum_y,
         SUM(sum_x2) AS sum_x2,
         SUM(sum_y2) AS sum_y2,
         SUM(sum_xy) AS sum_xy
       FROM league_pair_stats
       WHERE user_id IN (${ph}) AND other_user_id IN (${ph})
       GROUP BY user_id, other_user_id`
    )
    .bind(...uniqueIds, ...uniqueIds)
    .all<{
      user_id: string;
      other_user_id: string;
      leagues_together: number;
      points_given: number;
      upvotes_given: number;
      downvotes_given: number;
      rounds_scored: number;
      shared_tracks: number;
      sum_x: number;
      sum_y: number;
      sum_x2: number;
      sum_y2: number;
      sum_xy: number;
    }>();

  const cleanupStatements: D1PreparedStatement[] = [
    db
      .prepare(
        `DELETE FROM user_relationship_stats WHERE user_id IN (${ph}) AND other_user_id IN (${ph})`
      )
      .bind(...uniqueIds, ...uniqueIds),
  ];

  for (const row of aggRes.results ?? []) {
    cleanupStatements.push(
      db
        .prepare(
          `INSERT INTO user_relationship_stats (
            user_id, other_user_id, leagues_together,
            points_given, upvotes_given, downvotes_given, rounds_scored,
            shared_tracks, sum_x, sum_y, sum_x2, sum_y2, sum_xy, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          row.user_id,
          row.other_user_id,
          Number(row.leagues_together),
          Number(row.points_given),
          Number(row.upvotes_given),
          Number(row.downvotes_given),
          Number(row.rounds_scored),
          Number(row.shared_tracks),
          Number(row.sum_x),
          Number(row.sum_y),
          Number(row.sum_x2),
          Number(row.sum_y2),
          Number(row.sum_xy),
          nowIso
        )
    );
  }

  await db.batch(cleanupStatements);
}

export function fromLeaguePairStatRows(rows: LeaguePairStatRow[]): PairMetricAccumulator[] {
  return rows.map((r) => ({
    userId: r.user_id,
    otherUserId: r.other_user_id,
    leaguesTogether: 1,
    pointsGiven: Number(r.points_given),
    upvotesGiven: Number(r.upvotes_given),
    downvotesGiven: Number(r.downvotes_given),
    roundsScored: Number(r.rounds_scored),
    sharedTracks: Number(r.shared_tracks),
    sumX: Number(r.sum_x),
    sumY: Number(r.sum_y),
    sumX2: Number(r.sum_x2),
    sumY2: Number(r.sum_y2),
    sumXY: Number(r.sum_xy),
  }));
}

export async function getUserRelationshipsFromDb(
  db: D1Database,
  viewerUserId: string,
  restrictUserIds?: string[]
): Promise<UserRelationshipSummary> {
  const filterSet = restrictUserIds
    ? new Set(restrictUserIds.filter((id) => id !== viewerUserId))
    : null;

  const rowsRes = await db
    .prepare(
      `SELECT r.*,
         u1.username AS u1_username, u1.display_name AS u1_display_name, u1.avatar_hue AS u1_avatar_hue, u1.avatar_url AS u1_avatar_url,
         u2.username AS u2_username, u2.display_name AS u2_display_name, u2.avatar_hue AS u2_avatar_hue, u2.avatar_url AS u2_avatar_url
       FROM user_relationship_stats r
       JOIN users u1 ON u1.id = r.user_id
       JOIN users u2 ON u2.id = r.other_user_id
       WHERE r.user_id = ? OR r.other_user_id = ?`
    )
    .bind(viewerUserId, viewerUserId)
    .all<{
      user_id: string;
      other_user_id: string;
      leagues_together: number;
      points_given: number;
      upvotes_given: number;
      downvotes_given: number;
      rounds_scored: number;
      shared_tracks: number;
      sum_x: number;
      sum_y: number;
      sum_x2: number;
      sum_y2: number;
      sum_xy: number;
      u1_username: string;
      u1_display_name: string;
      u1_avatar_hue: number;
      u1_avatar_url: string | null;
      u2_username: string;
      u2_display_name: string;
      u2_avatar_hue: number;
      u2_avatar_url: string | null;
    }>();

  const usersById = new Map<string, UserIdentityMeta>();
  const accumulators: PairMetricAccumulator[] = [];

  for (const r of rowsRes.results ?? []) {
    const otherId = r.user_id === viewerUserId ? r.other_user_id : r.user_id;
    if (filterSet && !filterSet.has(otherId)) continue;

    usersById.set(r.user_id, {
      userId: r.user_id,
      username: r.u1_username,
      displayName: r.u1_display_name,
      avatarHue: r.u1_avatar_hue,
      avatarUrl: r.u1_avatar_url,
    });
    usersById.set(r.other_user_id, {
      userId: r.other_user_id,
      username: r.u2_username,
      displayName: r.u2_display_name,
      avatarHue: r.u2_avatar_hue,
      avatarUrl: r.u2_avatar_url,
    });

    accumulators.push({
      userId: r.user_id,
      otherUserId: r.other_user_id,
      leaguesTogether: Number(r.leagues_together),
      pointsGiven: Number(r.points_given),
      upvotesGiven: Number(r.upvotes_given),
      downvotesGiven: Number(r.downvotes_given),
      roundsScored: Number(r.rounds_scored),
      sharedTracks: Number(r.shared_tracks),
      sumX: Number(r.sum_x),
      sumY: Number(r.sum_y),
      sumX2: Number(r.sum_x2),
      sumY2: Number(r.sum_y2),
      sumXY: Number(r.sum_xy),
    });
  }

  return summarizeUserRelationships(viewerUserId, accumulators, usersById);
}

export async function getLeagueRelationshipsFromDb(
  db: D1Database,
  leagueId: string,
  viewerUserId: string
): Promise<UserRelationshipSummary | null> {
  const rowsRes = await db
    .prepare(
      `SELECT r.*,
         u1.username AS u1_username, u1.display_name AS u1_display_name, u1.avatar_hue AS u1_avatar_hue, u1.avatar_url AS u1_avatar_url,
         u2.username AS u2_username, u2.display_name AS u2_display_name, u2.avatar_hue AS u2_avatar_hue, u2.avatar_url AS u2_avatar_url
       FROM league_pair_stats r
       JOIN users u1 ON u1.id = r.user_id
       JOIN users u2 ON u2.id = r.other_user_id
       WHERE r.league_id = ? AND (r.user_id = ? OR r.other_user_id = ?)`
    )
    .bind(leagueId, viewerUserId, viewerUserId)
    .all<{
      user_id: string;
      other_user_id: string;
      points_given: number;
      upvotes_given: number;
      downvotes_given: number;
      rounds_scored: number;
      shared_tracks: number;
      sum_x: number;
      sum_y: number;
      sum_x2: number;
      sum_y2: number;
      sum_xy: number;
      u1_username: string;
      u1_display_name: string;
      u1_avatar_hue: number;
      u1_avatar_url: string | null;
      u2_username: string;
      u2_display_name: string;
      u2_avatar_hue: number;
      u2_avatar_url: string | null;
    }>();

  const rows = rowsRes.results ?? [];
  if (rows.length > 0) {
    const usersById = new Map<string, UserIdentityMeta>();
    const accumulators: PairMetricAccumulator[] = rows.map((r) => {
      usersById.set(r.user_id, {
        userId: r.user_id,
        username: r.u1_username,
        displayName: r.u1_display_name,
        avatarHue: r.u1_avatar_hue,
        avatarUrl: r.u1_avatar_url,
      });
      usersById.set(r.other_user_id, {
        userId: r.other_user_id,
        username: r.u2_username,
        displayName: r.u2_display_name,
        avatarHue: r.u2_avatar_hue,
        avatarUrl: r.u2_avatar_url,
      });
      return {
        userId: r.user_id,
        otherUserId: r.other_user_id,
        leaguesTogether: 1,
        pointsGiven: Number(r.points_given),
        upvotesGiven: Number(r.upvotes_given),
        downvotesGiven: Number(r.downvotes_given),
        roundsScored: Number(r.rounds_scored),
        sharedTracks: Number(r.shared_tracks),
        sumX: Number(r.sum_x),
        sumY: Number(r.sum_y),
        sumX2: Number(r.sum_x2),
        sumY2: Number(r.sum_y2),
        sumXY: Number(r.sum_xy),
      };
    });
    return summarizeUserRelationships(viewerUserId, accumulators, usersById, 1);
  }

  // Fallback for active leagues with at least 1 completed round before full season completion
  const completedRoundsRes = await db
    .prepare("SELECT * FROM rounds WHERE league_id = ? AND status = 'RESULTS' ORDER BY round_number ASC")
    .bind(leagueId)
    .all<RoundRow>();
  const completedRounds = completedRoundsRes.results ?? [];
  if (completedRounds.length === 0) {
    return null;
  }

  const membersRes = await db
    .prepare(
      `SELECT lm.*, u.username, u.display_name, u.avatar_hue, u.avatar_url
       FROM league_members lm
       JOIN users u ON u.id = lm.user_id
       WHERE lm.league_id = ?`
    )
    .bind(leagueId)
    .all<LeagueMemberRow>();
  const members = membersRes.results ?? [];

  const roundIds = completedRounds.map((r) => r.id);
  const ph = roundIds.map(() => '?').join(',');
  const [subsRes, votesRes, receiptsRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM submissions WHERE round_id IN (${ph})`)
      .bind(...roundIds)
      .all<SubmissionRow>(),
    db
      .prepare(`SELECT * FROM votes WHERE round_id IN (${ph})`)
      .bind(...roundIds)
      .all<VoteRow>(),
    db
      .prepare(`SELECT * FROM vote_receipts WHERE round_id IN (${ph})`)
      .bind(...roundIds)
      .all<VoteReceiptRow>(),
  ]);

  const metrics = computeLeaguePairMetrics(
    completedRounds,
    subsRes.results ?? [],
    votesRes.results ?? [],
    receiptsRes.results ?? [],
    members
  );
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
  return summarizeUserRelationships(viewerUserId, metrics, usersById, 1);
}
