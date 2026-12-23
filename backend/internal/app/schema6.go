package app

const Schema6 = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS comment_ban_until TIMESTAMPTZ;
ALTER TABLE media ADD COLUMN IF NOT EXISTS rating_sum INT NOT NULL DEFAULT 0;
ALTER TABLE media ADD COLUMN IF NOT EXISTS rating_count INT NOT NULL DEFAULT 0;
ALTER TABLE media ADD COLUMN IF NOT EXISTS comments_locked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS flag TEXT;
CREATE TABLE IF NOT EXISTS ratings (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  value SMALLINT NOT NULL CHECK (value BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, media_id));
CREATE INDEX IF NOT EXISTS ix_ratings_media ON ratings(media_id);
CREATE INDEX IF NOT EXISTS ix_media_toprated ON media (((rating_sum + 20.0) / (rating_count + 5.0)) DESC) WHERE status='published' AND rating_count >= 3;
CREATE INDEX IF NOT EXISTS ix_comments_user ON comments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_comments_parent ON comments(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_likes_target ON likes(target_type, target_id);
CREATE INDEX IF NOT EXISTS ix_reports_target ON reports(target_type, target_id);
`
