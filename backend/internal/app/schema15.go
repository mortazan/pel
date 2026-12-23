package app

const Schema15 = `
CREATE TABLE IF NOT EXISTS privacy_prefs (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  learn_activity BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
`
