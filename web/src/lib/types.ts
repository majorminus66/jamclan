export type RoundStatus = 'DRAFT' | 'SUBMITTING' | 'VOTING' | 'RESULTS';
export type PacingMode = 'steady' | 'accelerated' | 'speedy';
export type DeadlineMode = PacingMode;
export type ScheduleApplyScope = 'upcoming' | 'current' | 'all';

export interface User {
  id: string;
  username: string;
  displayName: string;
  avatarHue: number;
  email?: string | null;
  avatarUrl?: string | null;
}

/** Which sign-in methods an account has (GET /api/auth/me/security). */
export interface AccountSecurity {
  googleLinked: boolean;
  googleEmail: string | null;
  hasPin: boolean;
}

export type NotificationSettingKey =
  | 'clanLeagueStarted'
  | 'submissionsOpen'
  | 'votingOpen'
  | 'voting24h'
  | 'voting1h'
  | 'roundConcluded'
  | 'leagueConcluded';

export type NotificationSettings = Record<NotificationSettingKey, boolean>;

export interface NotificationState {
  settings: NotificationSettings;
  /** False until the server has VAPID keys configured. */
  pushConfigured: boolean;
  vapidPublicKey: string | null;
  /** Devices (browsers / installed apps) registered for this account. */
  deviceCount: number;
}

export interface LeagueRules {
  songsPerRound: number;
  pointsPerRound: number;
  maxPointsPerSong: number;
  downvotesPerRound: number;
  maxDownvotesPerSong: number;
  requireAllDownvotes: boolean;
}

export interface LeagueDeadlines {
  mode: DeadlineMode;
  submissionDurationHours: number;
  votingDurationHours: number;
  breakBetweenRoundsHours: number;
}

export interface LeagueMemberPreview {
  userId: string;
  displayName: string;
  username: string;
  avatarHue: number;
  avatarUrl?: string | null;
  role: string;
  joinedAt?: string;
}

export interface ActiveRoundSummary {
  id: string;
  roundNumber: number;
  prompt: string;
  status: RoundStatus;
  opensAt?: string | null;
  submissionDeadline: string | null;
  votingDeadline: string | null;
  spotifyPlaylistUrl: string | null;
  submittedCount: number;
  votedCount: number;
  userHasSubmitted: boolean;
  userHasVoted: boolean;
}

export interface LeagueListItem {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  hostUserId: string;
  role: 'host' | 'member' | string;
  accentTheme: string;
  clanId?: string | null;
  clanName?: string | null;
  completedAt?: string | null;
  isCompleted?: boolean;
  rules: LeagueRules;
  deadlines: LeagueDeadlines;
  memberCount: number;
  membersPreview: LeagueMemberPreview[];
  totalRounds: number;
  activeRound: ActiveRoundSummary | null;
  createdAt: string;
}

export interface RoundDetail {
  id: string;
  leagueId: string;
  roundNumber: number;
  prompt: string;
  description: string;
  status: RoundStatus;
  opensAt?: string | null;
  submissionDeadline: string | null;
  votingDeadline: string | null;
  spotifyPlaylistId: string | null;
  spotifyPlaylistUrl: string | null;
  createdAt: string;
  updatedAt: string;
  submittedCount?: number;
  votedCount?: number;
  userHasSubmitted?: boolean;
  userHasVoted?: boolean;
}

export interface SpotifyTrackSummary {
  id: string;
  name: string;
  artists: string;
  album: string;
  albumArtUrl: string;
  durationMs: number;
  spotifyUrl: string;
}

export interface SubmissionItem {
  id: string;
  slotIndex: number;
  spotifyTrackId: string;
  trackName: string;
  artistNames: string;
  albumName: string;
  albumArtUrl: string;
  durationMs: number;
  spotifyUrl: string;
  note: string;
  hideNoteUntilResults?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BallotTrack {
  id: string;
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
}

export interface VoteEntry {
  submissionId: string;
  points: number;
  comment: string;
}

export interface MemberRoundStatus {
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl?: string | null;
  role: string;
  submissionCount: number;
  hasSubmitted: boolean;
  hasVoted: boolean;
}

export interface VoterBreakdown {
  voterUserId: string;
  voterDisplayName: string;
  voterUsername: string;
  voterAvatarHue: number;
  voterAvatarUrl?: string | null;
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
  submitterAvatarUrl?: string | null;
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

export interface LeaderboardEntry {
  rank: number;
  isTied: boolean;
  tieBreakerReason: 'more_voters' | 'tied' | null;
  userId: string;
  username: string;
  displayName: string;
  avatarHue: number;
  avatarUrl?: string | null;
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

export interface LeagueDetailPayload {
  league: Omit<LeagueListItem, 'memberCount' | 'membersPreview' | 'totalRounds' | 'activeRound'>;
  clan?: {
    id: string;
    name: string;
    inviteCode: string;
  } | null;
  isCompleted: boolean;
  completedAt: string | null;
  members: LeagueMemberPreview[];
  rounds: RoundDetail[];
  leaderboard: {
    standings: LeaderboardEntry[];
    awards: LeagueAwards;
  };
  myRelationships?: {
    thisLeague: UserRelationshipSummary | null;
    allTime: UserRelationshipSummary | null;
  };
}

export interface RoundWorkspacePayload {
  league: {
    id: string;
    name: string;
    inviteCode: string;
    hostUserId: string;
    role: string;
    accentTheme: string;
    rules: LeagueRules;
    deadlines: LeagueDeadlines;
  };
  round: RoundDetail;
  blockingRound?: {
    id: string;
    roundNumber: number;
    status: RoundStatus;
  } | null;
  memberStatus: MemberRoundStatus[];
  mySubmissions: SubmissionItem[];
  ballotTracks: BallotTrack[];
  myVotes: VoteEntry[];
  hasVoted: boolean;
  effectivePointBudget: number;
  effectiveDownvoteBudget: number;
  liveResults: LiveSubmissionResult[] | null;
  liveVotedCount?: number;
  results: RankedSubmissionResult[] | null;
}

export interface ClanListItem {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  createdByUserId: string;
  role: 'admin' | 'member' | string;
  accentTheme: string;
  createdAt: string;
  memberCount: number;
  membersPreview: LeagueMemberPreview[];
  leagueCount: number;
  activeLeagueCount: number;
  completedLeagueCount: number;
}

export interface ClanHighlightLeader {
  userId: string;
  displayName: string;
  username: string;
  avatarHue: number;
  avatarUrl: string | null;
  value: number;
  tiedCount: number;
}

export interface ClanStandingEntry {
  rank: number;
  isTied: boolean;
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

export interface ClanDetailPayload {
  clan: Omit<
    ClanListItem,
    'memberCount' | 'membersPreview' | 'leagueCount' | 'activeLeagueCount' | 'completedLeagueCount'
  >;
  summary: {
    totalLeagues: number;
    completedLeagues: number;
    completedRounds: number;
  };
  members: LeagueMemberPreview[];
  highlights: {
    mostPoints: ClanHighlightLeader | null;
    mostLeagueVictories: ClanHighlightLeader | null;
    mostRoundVictories: ClanHighlightLeader | null;
    mostDownvotesReceived: ClanHighlightLeader | null;
    mostDownvotesGiven: ClanHighlightLeader | null;
  };
  standings: ClanStandingEntry[];
  leagues: Array<{
    id: string;
    name: string;
    description: string;
    inviteCode: string;
    role: string;
    isCompleted: boolean;
    completedAt: string | null;
    totalRounds: number;
    completedRounds: number;
    memberCount: number;
    activeRound: {
      id: string;
      roundNumber: number;
      prompt: string;
      status: RoundStatus;
    } | null;
    createdAt: string;
  }>;
  myRelationships: {
    inClan: UserRelationshipSummary;
    allTimeWithClan: UserRelationshipSummary;
  };
}
