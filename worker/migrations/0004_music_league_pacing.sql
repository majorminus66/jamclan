-- Mirror Music League pacing settings: Steady, Accelerated, Speedy + breaks + scheduled kickoff

ALTER TABLE leagues ADD COLUMN break_between_rounds_hours INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rounds ADD COLUMN opens_at TEXT;

UPDATE leagues SET deadline_mode = 'speedy' WHERE deadline_mode = 'aggressive';
UPDATE leagues SET deadline_mode = 'steady' WHERE deadline_mode IN ('fixed', 'manual');
