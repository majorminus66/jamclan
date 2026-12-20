-- Web push notifications (PWA). Per-user event toggles, device subscriptions, and a send log
-- that doubles as the dedupe key so each event is pushed at most once per user.
CREATE TABLE IF NOT EXISTS notification_settings (
  user_id TEXT PRIMARY KEY,
  clan_league_started INTEGER NOT NULL DEFAULT 1,
  submissions_open INTEGER NOT NULL DEFAULT 1,
  voting_open INTEGER NOT NULL DEFAULT 1,
  voting_24h INTEGER NOT NULL DEFAULT 1,
  voting_1h INTEGER NOT NULL DEFAULT 1,
  round_concluded INTEGER NOT NULL DEFAULT 1,
  league_concluded INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS notification_log (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, ref_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
