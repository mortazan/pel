package app

const Schema8 = `
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS body TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
CREATE INDEX IF NOT EXISTS ix_notif_user_id ON notifications(user_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_notif_unread ON notifications(user_id, id DESC) WHERE NOT is_read;
CREATE INDEX IF NOT EXISTS ix_notif_created ON notifications(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
`
