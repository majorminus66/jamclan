export type RoundStatus = 'DRAFT' | 'SUBMITTING' | 'VOTING' | 'RESULTS';
export type PacingMode = 'steady' | 'accelerated' | 'speedy';
export type DeadlineMode = PacingMode;
export type ScheduleApplyScope = 'upcoming' | 'current' | 'all';

export interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  SPOTIFY_CLIENT_ID: string;
  SPOTIFY_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  ALLOWED_ORIGINS?: string;
  /** Web push (VAPID). Public key is a var; the private key is a wrangler secret. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  avatarHue: number;
  email?: string | null;
  avatarUrl?: string | null;
}

export interface AppVariables {
  user: AuthUser;
}

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  avatar_hue: number;
  google_sub?: string | null;
  email?: string | null;
  avatar_url?: string | null;
  created_at: string;
}

export interface LeagueRow {
  id: string;
  name: string;
  description: string;
  invite_code: string;
  host_user_id: string;
  songs_per_round: number;
  points_per_round: number;
  max_points_per_song: number;
  downvotes_per_round: number;
  max_downvotes_per_song: number;
  require_all_downvotes: number;
  deadline_mode: string;
  submission_duration_hours: number;
  voting_duration_hours: number;
  break_between_rounds_hours: number;
  accent_theme: string;
  group_id?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface ClanRow {
  id: string;
  name: string;
  description: string;
  invite_code: string;
  created_by_user_id: string;
  accent_theme: string;
  created_at: string;
}

export interface ClanMemberRow {
  group_id: string;
  user_id: string;
  role: string;
  joined_at: string;
  username?: string;
  display_name?: string;
  avatar_hue?: number;
  avatar_url?: string | null;
}

export interface LeagueMemberRow {
  league_id: string;
  user_id: string;
  role: string;
  joined_at: string;
  username?: string;
  display_name?: string;
  avatar_hue?: number;
  avatar_url?: string | null;
}

export interface RoundRow {
  id: string;
  league_id: string;
  round_number: number;
  prompt: string;
  description: string;
  status: RoundStatus;
  opens_at: string | null;
  submission_deadline: string | null;
  voting_deadline: string | null;
  spotify_playlist_id: string | null;
  spotify_playlist_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubmissionRow {
  id: string;
  round_id: string;
  user_id: string;
  slot_index: number;
  spotify_track_id: string;
  track_name: string;
  artist_names: string;
  album_name: string;
  album_art_url: string;
  duration_ms: number;
  spotify_url: string;
  note: string;
  hide_note_until_results?: number;
  ballot_order: number | null;
  created_at: string;
  updated_at: string;
}

export interface VoteRow {
  id: string;
  round_id: string;
  voter_user_id: string;
  submission_id: string;
  points: number;
  comment: string;
  updated_at: string;
}

export interface VoteReceiptRow {
  round_id: string;
  voter_user_id: string;
  submitted_at: string;
}

export interface LeaguePairStatRow {
  league_id: string;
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
  recorded_at: string;
}

export interface UserRelationshipStatRow {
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
  updated_at: string;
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
