-- Optional visibility for submission comments: show during voting (0) or hide until voting ends (1)
ALTER TABLE submissions ADD COLUMN hide_note_until_results INTEGER NOT NULL DEFAULT 0;
