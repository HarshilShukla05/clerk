-- Daily counters for global abuse caps (for example new OAuth client registrations).
CREATE TABLE IF NOT EXISTS counters (
  name TEXT NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (name, day)
);

-- Activity feed for the admin dashboard: signups, app connections, sign-ins.
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  user_id TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_created ON events(created_at);

ALTER TABLE users ADD COLUMN last_seen_at INTEGER;
