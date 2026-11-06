-- Suggestions from visitors: a copy of one plan's days plus a note.
-- They never touch the plans table; editors review and adopt them by hand.
CREATE TABLE IF NOT EXISTS suggestions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  plan_key    TEXT NOT NULL,
  plan_name   TEXT NOT NULL DEFAULT '',
  data        TEXT NOT NULL,          -- JSON { days }
  who         TEXT NOT NULL,          -- hashed client address, for rate limiting only
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sugg_who ON suggestions(who, created_at);
