package app

// تگ‌های محتوایی (غیر از ID3) و فهرست «مرتبط‌ها»ی قابل‌ویرایش توسط مدیر
const Schema16 = `
CREATE TABLE IF NOT EXISTS tags (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  grp TEXT NOT NULL DEFAULT 'topic',
  aliases TEXT[] NOT NULL DEFAULT '{}',
  featured BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS media_tags (
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  tag_id BIGINT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, tag_id));
CREATE INDEX IF NOT EXISTS media_tags_tag_idx ON media_tags(tag_id);
CREATE TABLE IF NOT EXISTS media_related (
  media_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  related_id BIGINT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('pin','hide')),
  pos INT NOT NULL DEFAULT 0,
  PRIMARY KEY (media_id, related_id));
`
