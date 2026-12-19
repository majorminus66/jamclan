-- Per-username PIN/password sign-in throttling.
-- Rows are keyed by the normalized username that was attempted (whether or not the account
-- exists, so a lockout never reveals which usernames are real). Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS login_attempts (
  username TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  last_failed_at INTEGER
);
