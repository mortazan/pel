package app

const Schema2 = `
CREATE TABLE IF NOT EXISTS media_credits (
  id BIGSERIAL PRIMARY KEY, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE,
  role TEXT NOT NULL, name TEXT NOT NULL, position INT NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_credits_media ON media_credits(media_id);
CREATE TABLE IF NOT EXISTS lyrics (
  media_id BIGINT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
  poet TEXT, plain TEXT NOT NULL DEFAULT '', lrc TEXT NOT NULL DEFAULT '', translation TEXT,
  needs_review BOOLEAN NOT NULL DEFAULT true, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS follows (
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE, target_type TEXT NOT NULL, target_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, target_type, target_id));
CREATE TABLE IF NOT EXISTS playlists (
  id BIGSERIAL PRIMARY KEY, owner_id BIGINT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL,
  description TEXT, cover_url TEXT, visibility TEXT NOT NULL DEFAULT 'private', share_token TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS playlist_items (
  playlist_id BIGINT REFERENCES playlists(id) ON DELETE CASCADE, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE,
  position INT NOT NULL DEFAULT 0, PRIMARY KEY (playlist_id, media_id));
CREATE TABLE IF NOT EXISTS smart_playlists (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, cover_url TEXT,
  rules JSONB NOT NULL DEFAULT '{}', pinned BIGINT[] NOT NULL DEFAULT '{}', excluded BIGINT[] NOT NULL DEFAULT '{}',
  sort TEXT NOT NULL DEFAULT 'new');
CREATE TABLE IF NOT EXISTS history (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  media_id BIGINT REFERENCES media(id) ON DELETE CASCADE, position_sec INT NOT NULL DEFAULT 0,
  played_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_history_user ON history(user_id, played_at DESC);
CREATE TABLE IF NOT EXISTS bookmarks (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  media_id BIGINT REFERENCES media(id) ON DELETE CASCADE, position_sec INT NOT NULL, note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS comments (
  id BIGSERIAL PRIMARY KEY, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE, parent_id BIGINT, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_comments_media ON comments(media_id, status);
CREATE TABLE IF NOT EXISTS likes (
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE, target_type TEXT NOT NULL, target_id BIGINT NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id));
CREATE TABLE IF NOT EXISTS reports (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT, target_type TEXT NOT NULL, target_id BIGINT NOT NULL, reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS images (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, thumb_url TEXT,
  width INT, height INT, orientation TEXT, photographer TEXT, taken_at DATE, place TEXT, license TEXT,
  media_id BIGINT REFERENCES media(id) ON DELETE SET NULL, tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS media_covers (
  id BIGSERIAL PRIMARY KEY, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  url TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS media_versions (
  id BIGSERIAL PRIMARY KEY, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE, snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, occasion TEXT, event_date DATE NOT NULL,
  hijri_label TEXT, shamsi_label TEXT, description TEXT, category_slug TEXT);
CREATE INDEX IF NOT EXISTS ix_events_date ON events(event_date);
CREATE TABLE IF NOT EXISTS channels (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'live',
  play_id TEXT UNIQUE NOT NULL, stream_key TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'offline',
  title_now TEXT, next_title TEXT, next_at TIMESTAMPTZ, smart_slug TEXT, announcement TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS publish_jobs (
  id BIGSERIAL PRIMARY KEY, media_id BIGINT REFERENCES media(id) ON DELETE CASCADE, platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', caption TEXT, scheduled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  result_url TEXT, error TEXT, attempts INT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS ux_publish ON publish_jobs(media_id, platform) WHERE status IN ('pending','sending','done','retry');
CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
  price BIGINT NOT NULL DEFAULT 0, preview_url TEXT, file_path TEXT, meta JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'submitted', price BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}', is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_notif_user ON notifications(user_id, is_read);
`
