-- JamClan Initial D1 Schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_hue INTEGER NOT NULL DEFAULT 220,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leagues (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  invite_code TEXT NOT NULL UNIQUE,
  host_user_id TEXT NOT NULL,
  songs_per_round INTEGER NOT NULL DEFAULT 1,
  points_per_round INTEGER NOT NULL DEFAULT 10,
  max_points_per_song INTEGER NOT NULL DEFAULT 5,
  downvotes_per_round INTEGER NOT NULL DEFAULT 0,
  accent_theme TEXT NOT NULL DEFAULT 'aurora',
  created_at TEXT NOT NULL,
  FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS league_members (
  league_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id),
  FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  league_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  submission_deadline TEXT,
  voting_deadline TEXT,
  spotify_playlist_id TEXT,
  spotify_playlist_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE CASCADE,
  UNIQUE (league_id, round_number)
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  slot_index INTEGER NOT NULL DEFAULT 0,
  spotify_track_id TEXT NOT NULL,
  track_name TEXT NOT NULL,
  artist_names TEXT NOT NULL,
  album_name TEXT NOT NULL DEFAULT '',
  album_art_url TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  spotify_url TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  ballot_order INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (round_id, spotify_track_id),
  UNIQUE (round_id, user_id, slot_index)
);

CREATE TABLE IF NOT EXISTS votes (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL,
  voter_user_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  points INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
  FOREIGN KEY (voter_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE,
  UNIQUE (round_id, voter_user_id, submission_id)
);

CREATE TABLE IF NOT EXISTS vote_receipts (
  round_id TEXT NOT NULL,
  voter_user_id TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  PRIMARY KEY (round_id, voter_user_id),
  FOREIGN KEY (round_id) REFERENCES rounds(id) ON DELETE CASCADE,
  FOREIGN KEY (voter_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_league_members_user ON league_members(user_id);
CREATE INDEX IF NOT EXISTS idx_rounds_league ON rounds(league_id);
CREATE INDEX IF NOT EXISTS idx_submissions_round ON submissions(round_id);
CREATE INDEX IF NOT EXISTS idx_votes_round ON votes(round_id);
CREATE INDEX IF NOT EXISTS idx_votes_voter ON votes(round_id, voter_user_id);
