package app

const Schema14 = `
CREATE TABLE IF NOT EXISTS reel_views (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reel_id BIGINT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  watched_sec REAL NOT NULL DEFAULT 0,
  loops INT NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, reel_id));
CREATE INDEX IF NOT EXISTS ix_reel_views_user ON reel_views(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS ix_reel_views_reel ON reel_views(reel_id);
`
