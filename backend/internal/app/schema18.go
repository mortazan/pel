package app

const Schema18 = `
ALTER TABLE artists ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'madah';
CREATE TABLE IF NOT EXISTS page_items (
  id BIGSERIAL PRIMARY KEY, page TEXT NOT NULL,
  parent_id BIGINT REFERENCES page_items(id) ON DELETE CASCADE,
  ref TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, image_url TEXT NOT NULL DEFAULT '', href TEXT NOT NULL,
  hidden BOOLEAN NOT NULL DEFAULT false, position INT NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_page_items ON page_items(page, position);
`
