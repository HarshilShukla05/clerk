CREATE TABLE discomp_links (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fleet_id TEXT NOT NULL,
  sealed_key TEXT NOT NULL,
  UNIQUE(user_id, fleet_id)
);

-- Retry the same submission after a lost reply. Never put private results in transcript_bodies.
CREATE TABLE private_jobs (
  user_id TEXT NOT NULL,
  fleet_id TEXT NOT NULL,
  cache_key TEXT NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  submission TEXT NOT NULL,
  job_id TEXT,
  body TEXT,
  PRIMARY KEY(user_id, fleet_id, cache_key),
  FOREIGN KEY(user_id, fleet_id) REFERENCES discomp_links(user_id, fleet_id) ON DELETE CASCADE
);
