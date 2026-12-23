CREATE TABLE IF NOT EXISTS boards (name varchar(64) PRIMARY KEY);
ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS board varchar(64);
