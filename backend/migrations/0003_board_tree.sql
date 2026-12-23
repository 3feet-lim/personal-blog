ALTER TABLE boards ADD COLUMN IF NOT EXISTS parent_key varchar(64);
ALTER TABLE boards ADD COLUMN IF NOT EXISTS title varchar(64);
