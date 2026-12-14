-- JamClan Groups, League Completion & Persistent Relationship Stats

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  invite_code TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT NOT NULL,
  accent_theme TEXT NOT NULL DEFAULT 'aurora',
  created_at TEXT NOT NULL,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id),
  FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE leagues ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE SET NULL;
ALTER TABLE leagues ADD COLUMN completed_at TEXT;

CREATE TABLE IF NOT EXISTS league_pair_stats (
  league_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  other_user_id TEXT NOT NULL,
  points_given INTEGER NOT NULL DEFAULT 0,
  upvotes_given INTEGER NOT NULL DEFAULT 0,
  downvotes_given INTEGER NOT NULL DEFAULT 0,
  rounds_scored INTEGER NOT NULL DEFAULT 0,
  shared_tracks INTEGER NOT NULL DEFAULT 0,
  sum_x REAL NOT NULL DEFAULT 0,
  sum_y REAL NOT NULL DEFAULT 0,
  sum_x2 REAL NOT NULL DEFAULT 0,
  sum_y2 REAL NOT NULL DEFAULT 0,
  sum_xy REAL NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id, other_user_id),
  FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (other_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_relationship_stats (
  user_id TEXT NOT NULL,
  other_user_id TEXT NOT NULL,
  leagues_together INTEGER NOT NULL DEFAULT 0,
  points_given INTEGER NOT NULL DEFAULT 0,
  upvotes_given INTEGER NOT NULL DEFAULT 0,
  downvotes_given INTEGER NOT NULL DEFAULT 0,
  rounds_scored INTEGER NOT NULL DEFAULT 0,
  shared_tracks INTEGER NOT NULL DEFAULT 0,
  sum_x REAL NOT NULL DEFAULT 0,
  sum_y REAL NOT NULL DEFAULT 0,
  sum_x2 REAL NOT NULL DEFAULT 0,
  sum_y2 REAL NOT NULL DEFAULT 0,
  sum_xy REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, other_user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (other_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_leagues_group ON leagues(group_id);
CREATE INDEX IF NOT EXISTS idx_league_pair_stats_user ON league_pair_stats(user_id);
CREATE INDEX IF NOT EXISTS idx_league_pair_stats_other ON league_pair_stats(other_user_id);
CREATE INDEX IF NOT EXISTS idx_user_rel_user ON user_relationship_stats(user_id);
CREATE INDEX IF NOT EXISTS idx_user_rel_other ON user_relationship_stats(other_user_id);
