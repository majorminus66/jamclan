import type { LeagueMemberRow, RoundRow, SubmissionRow, VoteRow } from '../types';

export interface LeagueScoringRules {
  pointsPerRound: number;
  maxPointsPerSong: number;
  downvotesPerRound: number;
  maxDownvotesPerSong?: number;
  requireAllDownvotes?: boolean;
}

export interface BallotEntryInput {
  submissionId: string;
  points: number;
  comment?: string;
}

export interface SanitizedBallotEntry {
  submissionId: string;
  points: number;
  comment: string;
}

export interface BallotValidationResult {
  ok: boolean;
  error?: string;
  effectivePointBudget: number;
  effectiveDownvoteBudget: number;
  entries: SanitizedBallotEntry[];
}

export function computeEffectivePointBudget(
  rules: LeagueScoringRules,
  otherTracksCount: number
): number {
  if (otherTracksCount <= 0) return 0;
  return Math.min(rules.pointsPerRound, otherTracksCount * rules.maxPointsPerSong);
}

export function computeEffectiveDownvoteBudget(
  rules: LeagueScoringRules,
  otherTracksCount: number
): number {
  if (rules.downvotesPerRound <= 0 || otherTracksCount <= 0) return 0;
  const maxDownPerSong = Math.max(1, rules.maxDownvotesPerSong ?? 1);
  if (rules.requireAllDownvotes) {
    const effectivePointBudget = computeEffectivePointBudget(rules, otherTracksCount);
    const minPositiveTracks =
      effectivePointBudget > 0 ? Math.ceil(effectivePointBudget / rules.maxPointsPerSong) : 0;
    const tracksLeftForDownvotes = Math.max(0, otherTracksCount - minPositiveTracks);
    return Math.min(rules.downvotesPerRound, tracksLeftForDownvotes * maxDownPerSong);
  }
  return Math.min(rules.downvotesPerRound, otherTracksCount * maxDownPerSong);
}

export function validateBallot(params: {
  rules: LeagueScoringRules;
  entries: BallotEntryInput[];
  submissions: Array<{ id: string; user_id: string }>;
  voterUserId: string;
}): BallotValidationResult {
  const { rules, entries, submissions, voterUserId } = params;
  const subById = new Map(submissions.map((s) => [s.id, s]));
  const otherTracksCount = submissions.filter((s) => s.user_id !== voterUserId).length;
  const effectivePointBudget = computeEffectivePointBudget(rules, otherTracksCount);
  const effectiveDownvoteBudget = computeEffectiveDownvoteBudget(rules, otherTracksCount);
  const maxDownPerSong = Math.max(1, rules.maxDownvotesPerSong ?? 1);

  const seen = new Set<string>();
  const sanitized: SanitizedBallotEntry[] = [];
  let positiveTotal = 0;
  let downvoteTotal = 0;

  for (const raw of entries) {
    if (!raw || typeof raw.submissionId !== 'string') {
      return {
        ok: false,
        error: 'Invalid ballot entry.',
        effectivePointBudget,
        effectiveDownvoteBudget,
        entries: [],
      };
    }
    if (seen.has(raw.submissionId)) {
      return {
        ok: false,
        error: 'Duplicate track in ballot.',
        effectivePointBudget,
        effectiveDownvoteBudget,
        entries: [],
      };
    }
    seen.add(raw.submissionId);

    const sub = subById.get(raw.submissionId);
    if (!sub) {
      return {
        ok: false,
        error: 'Ballot references an unknown track.',
        effectivePointBudget,
        effectiveDownvoteBudget,
        entries: [],
      };
    }

    const points = Number(raw.points);
    if (!Number.isInteger(points)) {
      return {
        ok: false,
        error: 'Vote points must be whole numbers.',
        effectivePointBudget,
        effectiveDownvoteBudget,
        entries: [],
      };
    }

    const comment = typeof raw.comment === 'string' ? raw.comment.trim().slice(0, 280) : '';

    if (sub.user_id === voterUserId) {
      if (points !== 0) {
        return {
          ok: false,
          error: 'You cannot assign points to your own track.',
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
      if (comment.length > 0) {
        return {
          ok: false,
          error: 'You cannot comment on your own track on the ballot.',
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
      continue;
    }

    if (points > 0) {
      if (points > rules.maxPointsPerSong) {
        return {
          ok: false,
          error: `You can award at most ${rules.maxPointsPerSong} points per song.`,
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
      positiveTotal += points;
    } else if (points < 0) {
      if (rules.downvotesPerRound <= 0) {
        return {
          ok: false,
          error: 'Downvotes are disabled for this league.',
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
      const downMag = Math.abs(points);
      if (downMag > maxDownPerSong) {
        return {
          ok: false,
          error: `You can assign at most -${maxDownPerSong} downvote points per song.`,
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
      downvoteTotal += downMag;
      if (downvoteTotal > rules.downvotesPerRound) {
        return {
          ok: false,
          error: `You can spend at most ${rules.downvotesPerRound} downvote point(s) per round.`,
          effectivePointBudget,
          effectiveDownvoteBudget,
          entries: [],
        };
      }
    }

    if (points !== 0 || comment.length > 0) {
      sanitized.push({ submissionId: raw.submissionId, points, comment });
    }
  }

  if (otherTracksCount === 0) {
    if (positiveTotal !== 0 || downvoteTotal !== 0) {
      return {
        ok: false,
        error: 'There are no other players’ tracks to score in this round.',
        effectivePointBudget,
        effectiveDownvoteBudget,
        entries: [],
      };
    }
    return { ok: true, effectivePointBudget, effectiveDownvoteBudget, entries: sanitized };
  }

  if (positiveTotal !== effectivePointBudget) {
    return {
      ok: false,
      error: `Spend all ${effectivePointBudget} upvote points before submitting (currently ${positiveTotal} of ${effectivePointBudget}).`,
      effectivePointBudget,
      effectiveDownvoteBudget,
      entries: [],
    };
  }

  if (rules.requireAllDownvotes && effectiveDownvoteBudget > 0 && downvoteTotal !== effectiveDownvoteBudget) {
    return {
      ok: false,
      error: `Spend all ${effectiveDownvoteBudget} downvote point(s) before submitting (currently ${downvoteTotal} of ${effectiveDownvoteBudget}).`,
      effectivePointBudget,
      effectiveDownvoteBudget,
      entries: [],
    };
  }

  return { ok: true, effectivePointBudget, effectiveDownvoteBudget, entries: sanitized };
}

export interface VoterBreakdown {
  voterUserId: string;
  voterDisplayName: string;
  voterUsername: string;
  voterAvatarHue: number;
  voterAvatarUrl: string | null;
  points: number;
  comment: string;
}

export interface RankedSubmissionResult {
  rank: number;
  isTied: boolean;
  tieBreakerReason: 'more_voters' | 'highest_single_vote' | 'tied' | null;
  submissionId: string;
  spotifyTrackId: string;
  trackName: string;
  artistNames: string;
  albumName: string;
  albumArtUrl: string;
  durationMs: number;
  spotifyUrl: string;
  note: string;
  submitterUserId: string;
  submitterDisplayName: string;
  submitterUsername: string;
  submitterAvatarHue: number;
  submitterAvatarUrl: string | null;
  totalPoints: number;
  positivePoints: number;
  downvotes: number;
  voterCount: number;
  highestSingleVote: number;
  voters: VoterBreakdown[];
}

export interface LiveAnonymousComment {
  points: number;
  comment: string;
  isMyVote: boolean;
}

export interface LiveSubmissionResult {
  rank: number;
  isTied: boolean;
  tieBreakerReason: 'more_voters' | 'highest_single_vote' | 'tied' | null;
  submissionId: string;
  spotifyTrackId: string;
  trackName: string;
  artistNames: string;
  albumName: string;
  albumArtUrl: string;
  durationMs: number;
  spotifyUrl: string;
  note: string;
  noteHiddenUntilResults?: boolean;
  isOwnSubmission: boolean;
  totalPoints: number;
  positivePoints: number;
  downvotes: number;
  voterCount: number;
  highestSingleVote: number;
  myPoints: number | null;
  anonymousComments: LiveAnonymousComment[];
}

export function computeRoundResults(
  submissions: SubmissionRow[],
  votes: VoteRow[],
  members: LeagueMemberRow[]
): RankedSubmissionResult[] {
  const memberById = new Map(members.map((m) => [m.user_id, m]));
  const votesBySub = new Map<string, VoteRow[]>();

  for (const vote of votes) {
    const list = votesBySub.get(vote.submission_id) ?? [];
    list.push(vote);
    votesBySub.set(vote.submission_id, list);
  }

  const enriched: RankedSubmissionResult[] = submissions.map((sub) => {
    const subVotes = votesBySub.get(sub.id) ?? [];
    const submitter = memberById.get(sub.user_id);

    let totalPoints = 0;
    let positivePoints = 0;
    let downvotes = 0;
    let voterCount = 0;
    let highestSingleVote = 0;

    const voters: VoterBreakdown[] = subVotes
      .map((v) => {
        totalPoints += v.points;
        if (v.points > 0) {
          positivePoints += v.points;
          voterCount += 1;
          if (v.points > highestSingleVote) {
            highestSingleVote = v.points;
          }
        } else if (v.points < 0) {
          downvotes += Math.abs(v.points);
        }
        const voter = memberById.get(v.voter_user_id);
        return {
          voterUserId: v.voter_user_id,
          voterDisplayName: voter?.display_name ?? 'Player',
          voterUsername: voter?.username ?? 'player',
          voterAvatarHue: voter?.avatar_hue ?? 220,
          voterAvatarUrl: voter?.avatar_url ?? null,
          points: v.points,
          comment: v.comment,
        };
      })
      .sort((a, b) => b.points - a.points || a.voterDisplayName.localeCompare(b.voterDisplayName));

    return {
      rank: 0,
      isTied: false,
      tieBreakerReason: null,
      submissionId: sub.id,
      spotifyTrackId: sub.spotify_track_id,
      trackName: sub.track_name,
      artistNames: sub.artist_names,
      albumName: sub.album_name,
      albumArtUrl: sub.album_art_url,
      durationMs: sub.duration_ms,
      spotifyUrl: sub.spotify_url,
      note: sub.note,
      submitterUserId: sub.user_id,
      submitterDisplayName: submitter?.display_name ?? 'Unknown',
      submitterUsername: submitter?.username ?? 'unknown',
      submitterAvatarHue: submitter?.avatar_hue ?? 220,
      submitterAvatarUrl: submitter?.avatar_url ?? null,
      totalPoints,
      positivePoints,
      downvotes,
      voterCount,
      highestSingleVote,
      voters,
    };
  });

  // Music League round ranking rules:
  // 1. Total points DESC
  // 2. Number of unique positive voters DESC
  // 3. Highest points from a single voter DESC
  // 4. Deterministic display sort by track name ASC (not a tiebreaker)
  enriched.sort(
    (a, b) =>
      b.totalPoints - a.totalPoints ||
      b.voterCount - a.voterCount ||
      b.highestSingleVote - a.highestSingleVote ||
      a.trackName.localeCompare(b.trackName)
  );

  for (let i = 0; i < enriched.length; i++) {
    if (i === 0) {
      enriched[i].rank = 1;
    } else {
      const prev = enriched[i - 1];
      const cur = enriched[i];
      const exactTie =
        prev.totalPoints === cur.totalPoints &&
        prev.voterCount === cur.voterCount &&
        prev.highestSingleVote === cur.highestSingleVote;
      cur.rank = exactTie ? prev.rank : i + 1;
    }
  }

  for (const item of enriched) {
    const sameTotalPeers = enriched.filter(
      (other) => other !== item && other.totalPoints === item.totalPoints
    );
    if (sameTotalPeers.length === 0) continue;

    if (sameTotalPeers.some((other) => other.rank === item.rank)) {
      item.isTied = true;
      item.tieBreakerReason = 'tied';
    } else if (sameTotalPeers.some((other) => other.voterCount === item.voterCount)) {
      item.tieBreakerReason = 'highest_single_vote';
    } else {
      item.tieBreakerReason = 'more_voters';
    }
  }

  return enriched;
}

export function computeLiveRoundResults(
  submissions: SubmissionRow[],
  votes: VoteRow[],
  members: LeagueMemberRow[],
  viewerUserId: string
): LiveSubmissionResult[] {
  const subById = new Map(submissions.map((s) => [s.id, s]));
  const ranked = computeRoundResults(submissions, votes, members);
  return ranked.map((item) => {
    const sub = subById.get(item.submissionId);
    const hideNote = Boolean(sub?.hide_note_until_results);
    const isOwnSubmission = item.submitterUserId === viewerUserId;
    const ownVote = item.voters.find((v) => v.voterUserId === viewerUserId);
    const anonymousComments: LiveAnonymousComment[] = item.voters
      .filter((v) => v.comment.trim().length > 0)
      .map((v) => ({
        points: v.points,
        comment: v.comment,
        isMyVote: v.voterUserId === viewerUserId,
      }));

    return {
      rank: item.rank,
      isTied: item.isTied,
      tieBreakerReason: item.tieBreakerReason,
      submissionId: item.submissionId,
      spotifyTrackId: item.spotifyTrackId,
      trackName: item.trackName,
      artistNames: item.artistNames,
      albumName: item.albumName,
      albumArtUrl: item.albumArtUrl,
      durationMs: item.durationMs,
      spotifyUrl: item.spotifyUrl,
      note: hideNote ? '' : item.note,
      noteHiddenUntilResults: isOwnSubmission && hideNote && item.note.trim().length > 0,
      isOwnSubmission,
      totalPoints: item.totalPoints,
      positivePoints: item.positivePoints,
      downvotes: item.downvotes,
      voterCount: item.voterCount,
      highestSingleVote: item.highestSingleVote,
      myPoints: ownVote ? ownVote.points : null,
      anonymousComments,
    };
  });
}

export interface LeaderboardEntry {
  rank: number;
  isTied: boolean;
  tieBreakerReason: 'more_voters' | 'tied' | null;
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl: string | null;
  role: string;
  totalPoints: number;
  totalVoters: number;
  downvotesReceived: number;
  downvotesGiven: number;
  roundsParticipated: number;
  roundWins: number;
  averagePointsPerRound: number;
  bestTrack: {
    trackName: string;
    artistNames: string;
    points: number;
    roundPrompt: string;
  } | null;
}

export interface LeagueAwards {
  crowdPleaser: {
    trackName: string;
    artistNames: string;
    submitterName: string;
    voterCount: number;
    totalPoints: number;
  } | null;
  biggestFan: {
    fromName: string;
    toName: string;
    totalPointsGiven: number;
  } | null;
  polarizingPick: {
    trackName: string;
    artistNames: string;
    submitterName: string;
    downvotes: number;
    positivePoints: number;
  } | null;
}

export function computeLeagueLeaderboard(
  rounds: RoundRow[],
  submissions: SubmissionRow[],
  votes: VoteRow[],
  members: LeagueMemberRow[]
): { standings: LeaderboardEntry[]; awards: LeagueAwards } {
  const completedRounds = rounds.filter((r) => r.status === 'RESULTS');
  const completedRoundMap = new Map(completedRounds.map((r) => [r.id, r]));

  const statsMap = new Map<
    string,
    {
      totalPoints: number;
      totalVoters: number;
      downvotesReceived: number;
      downvotesGiven: number;
      roundIds: Set<string>;
      roundWins: number;
      bestTrack: LeaderboardEntry['bestTrack'];
    }
  >();

  for (const m of members) {
    statsMap.set(m.user_id, {
      totalPoints: 0,
      totalVoters: 0,
      downvotesReceived: 0,
      downvotesGiven: 0,
      roundIds: new Set<string>(),
      roundWins: 0,
      bestTrack: null,
    });
  }

  const pairAffinity = new Map<string, { fromId: string; toId: string; points: number }>();
  let crowdPleaser: LeagueAwards['crowdPleaser'] = null;
  let polarizingPick: LeagueAwards['polarizingPick'] = null;

  for (const round of completedRounds) {
    const roundSubs = submissions.filter((s) => s.round_id === round.id);
    const roundVotes = votes.filter((v) => v.round_id === round.id);
    const ranked = computeRoundResults(roundSubs, roundVotes, members);

    const winnersPaid = new Set<string>();
    const hasAnyVotes = ranked.some((r) => r.totalPoints > 0 || r.voterCount > 0);

    for (const item of ranked) {
      const entry = statsMap.get(item.submitterUserId);
      if (entry) {
        entry.totalPoints += item.totalPoints;
        entry.totalVoters += item.voterCount;
        entry.downvotesReceived += item.downvotes;
        entry.roundIds.add(round.id);
        if (hasAnyVotes && item.rank === 1 && !winnersPaid.has(item.submitterUserId)) {
          entry.roundWins += 1;
          winnersPaid.add(item.submitterUserId);
        }
        if (!entry.bestTrack || item.totalPoints > entry.bestTrack.points) {
          entry.bestTrack = {
            trackName: item.trackName,
            artistNames: item.artistNames,
            points: item.totalPoints,
            roundPrompt: round.prompt,
          };
        }
      }

      if (
        item.voterCount > 0 &&
        (!crowdPleaser ||
          item.voterCount > crowdPleaser.voterCount ||
          (item.voterCount === crowdPleaser.voterCount && item.totalPoints > crowdPleaser.totalPoints))
      ) {
        crowdPleaser = {
          trackName: item.trackName,
          artistNames: item.artistNames,
          submitterName: item.submitterDisplayName,
          voterCount: item.voterCount,
          totalPoints: item.totalPoints,
        };
      }

      if (
        item.downvotes > 0 &&
        (!polarizingPick ||
          item.downvotes > polarizingPick.downvotes ||
          (item.downvotes === polarizingPick.downvotes &&
            item.positivePoints > polarizingPick.positivePoints))
      ) {
        polarizingPick = {
          trackName: item.trackName,
          artistNames: item.artistNames,
          submitterName: item.submitterDisplayName,
          downvotes: item.downvotes,
          positivePoints: item.positivePoints,
        };
      }

      for (const v of item.voters) {
        if (v.points < 0) {
          const voterEntry = statsMap.get(v.voterUserId);
          if (voterEntry) {
            voterEntry.downvotesGiven += Math.abs(v.points);
          }
        }
        if (v.points > 0 && v.voterUserId !== item.submitterUserId) {
          const key = `${v.voterUserId}->${item.submitterUserId}`;
          const existing = pairAffinity.get(key) ?? {
            fromId: v.voterUserId,
            toId: item.submitterUserId,
            points: 0,
          };
          existing.points += v.points;
          pairAffinity.set(key, existing);
        }
      }
    }
  }

  for (const sub of submissions) {
    if (!completedRoundMap.has(sub.round_id)) continue;
    statsMap.get(sub.user_id)?.roundIds.add(sub.round_id);
  }

  const standings: LeaderboardEntry[] = members.map((m) => {
    const s = statsMap.get(m.user_id) ?? {
      totalPoints: 0,
      totalVoters: 0,
      downvotesReceived: 0,
      downvotesGiven: 0,
      roundIds: new Set<string>(),
      roundWins: 0,
      bestTrack: null,
    };
    const roundsParticipated = s.roundIds.size;
    return {
      rank: 0,
      isTied: false,
      tieBreakerReason: null,
      userId: m.user_id,
      username: m.username ?? 'player',
      displayName: m.display_name ?? 'Player',
      avatarHue: m.avatar_hue ?? 220,
      avatarUrl: m.avatar_url ?? null,
      role: m.role,
      totalPoints: s.totalPoints,
      totalVoters: s.totalVoters,
      downvotesReceived: s.downvotesReceived,
      downvotesGiven: s.downvotesGiven,
      roundsParticipated,
      roundWins: s.roundWins,
      averagePointsPerRound:
        roundsParticipated > 0 ? Math.round((s.totalPoints / roundsParticipated) * 10) / 10 : 0,
      bestTrack: s.bestTrack,
    };
  });

  // Music League season standings rules:
  // 1. Total points DESC
  // 2. Total unique voters across rounds DESC
  // 3. Deterministic display sort
  standings.sort(
    (a, b) =>
      b.totalPoints - a.totalPoints ||
      b.totalVoters - a.totalVoters ||
      a.displayName.localeCompare(b.displayName)
  );

  for (let i = 0; i < standings.length; i++) {
    if (i === 0) {
      standings[i].rank = 1;
    } else {
      const prev = standings[i - 1];
      const cur = standings[i];
      cur.rank =
        prev.totalPoints === cur.totalPoints && prev.totalVoters === cur.totalVoters
          ? prev.rank
          : i + 1;
    }
  }

  for (const item of standings) {
    const sameTotalPeers = standings.filter(
      (other) => other !== item && other.totalPoints === item.totalPoints
    );
    if (sameTotalPeers.length === 0) continue;
    if (sameTotalPeers.some((other) => other.rank === item.rank)) {
      item.isTied = true;
      item.tieBreakerReason = 'tied';
    } else {
      item.tieBreakerReason = 'more_voters';
    }
  }

  const memberById = new Map(members.map((m) => [m.user_id, m]));
  let biggestFan: LeagueAwards['biggestFan'] = null;
  for (const pair of pairAffinity.values()) {
    if (!biggestFan || pair.points > biggestFan.totalPointsGiven) {
      biggestFan = {
        fromName: memberById.get(pair.fromId)?.display_name ?? 'Player',
        toName: memberById.get(pair.toId)?.display_name ?? 'Player',
        totalPointsGiven: pair.points,
      };
    }
  }

  return {
    standings,
    awards: {
      crowdPleaser,
      biggestFan,
      polarizingPick,
    },
  };
}
