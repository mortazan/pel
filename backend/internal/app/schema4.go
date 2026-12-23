package app

const Schema4 = `
CREATE TABLE IF NOT EXISTS poets (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, name_norm TEXT NOT NULL,
  bio TEXT, avatar_url TEXT, era TEXT, born_year INT, died_year INT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS ux_poets_norm ON poets(name_norm);
ALTER TABLE lyrics ADD COLUMN IF NOT EXISTS poet_id BIGINT REFERENCES poets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_lyrics_poet ON lyrics(poet_id);
CREATE TABLE IF NOT EXISTS hayats (
  id BIGSERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, city TEXT, description TEXT,
  avatar_url TEXT, cover_url TEXT, schedule TEXT, address TEXT, links JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE media ADD COLUMN IF NOT EXISTS hayat_id BIGINT REFERENCES hayats(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_media_hayat ON media(hayat_id, id DESC);
ALTER TABLE media ADD COLUMN IF NOT EXISTS thumbs JSONB;
`
