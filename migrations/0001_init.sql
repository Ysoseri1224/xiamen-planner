-- Plans: one row per named schedule (preset or user-created)
CREATE TABLE IF NOT EXISTS plans (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  data        TEXT NOT NULL,           -- JSON
  version     INTEGER NOT NULL DEFAULT 1,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every save is kept so a bad edit can be rolled back
CREATE TABLE IF NOT EXISTS plan_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id     TEXT NOT NULL,
  version     INTEGER NOT NULL,
  data        TEXT NOT NULL,
  saved_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_history_plan ON plan_history(plan_id, version);

-- AMap route results, keyed by mode + rounded coordinates
CREATE TABLE IF NOT EXISTS route_cache (
  key         TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,
  duration_s  INTEGER,
  distance_m  INTEGER,
  fetched_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
