package app

const Schema7 = `
ALTER TABLE push_prefs ADD COLUMN IF NOT EXISTS replies BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
`
