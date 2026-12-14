-- JamClan Upvote/Downvote Adjustments & League Deadline Modes

ALTER TABLE leagues ADD COLUMN max_downvotes_per_song INTEGER NOT NULL DEFAULT 1;
ALTER TABLE leagues ADD COLUMN require_all_downvotes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE leagues ADD COLUMN deadline_mode TEXT NOT NULL DEFAULT 'aggressive';
ALTER TABLE leagues ADD COLUMN submission_duration_hours INTEGER NOT NULL DEFAULT 72;
ALTER TABLE leagues ADD COLUMN voting_duration_hours INTEGER NOT NULL DEFAULT 48;
