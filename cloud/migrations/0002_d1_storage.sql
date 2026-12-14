-- Free plan: transcripts live in D1 (5 GB free) instead of R2, and the too-long cache leaves KV
-- (KV allows 1,000 writes a day on the free plan).
CREATE TABLE IF NOT EXISTS transcript_bodies (
  key TEXT PRIMARY KEY,
  body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS durations (
  id TEXT PRIMARY KEY,
  seconds INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
