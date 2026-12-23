package app

const Schema11 = `
CREATE TABLE IF NOT EXISTS media_feedback (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, media_id));
CREATE INDEX IF NOT EXISTS ix_feedback_neg ON media_feedback(user_id) WHERE value = -1;
CREATE TABLE IF NOT EXISTS watch_later (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, media_id));
CREATE INDEX IF NOT EXISTS ix_later_user ON watch_later(user_id, created_at DESC);
`
