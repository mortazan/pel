package app

const Schema9 = `
ALTER TABLE reels ADD COLUMN IF NOT EXISTS path_sd TEXT;
ALTER TABLE reels ADD COLUMN IF NOT EXISTS duration_sec REAL;
CREATE INDEX IF NOT EXISTS ix_reels_popular ON reels(status, views DESC, id DESC);
`
