-- Applied to the live referral-dashboard D1 database 2026-12-18. The worker also creates it if missing.
CREATE TABLE IF NOT EXISTS fees (id TEXT PRIMARY KEY, pct TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
ALTER TABLE fees ADD COLUMN referrer TEXT NOT NULL DEFAULT '';  -- applied 2026-12-18
ALTER TABLE fees ADD COLUMN proc_std TEXT NOT NULL DEFAULT '';  -- applied 2026-12-18
ALTER TABLE fees ADD COLUMN proc_other TEXT NOT NULL DEFAULT '';  -- applied 2026-12-18
