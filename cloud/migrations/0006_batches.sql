-- Profile and multi-link transcripts (docs/profile-transcripts.md).
CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,              -- profile | links
  source_url TEXT,                 -- the normalized profile link (kind = profile)
  platform TEXT,
  handle TEXT,
  title TEXT,                      -- channel name from the listing
  days INTEGER,
  max_items INTEGER NOT NULL,
  lang TEXT,
  list_urls TEXT,                  -- JSON array of listing URLs (built by the Worker)
  status TEXT NOT NULL,            -- listing | running | done | failed
  error_code TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX batches_user ON batches(user_id, created_at);
CREATE INDEX batches_status ON batches(status);

CREATE TABLE batch_items (
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,            -- 0 = newest
  url TEXT NOT NULL,
  title TEXT,
  posted_at INTEGER,
  duration INTEGER,
  status TEXT NOT NULL,            -- pending | running | done | failed | skipped
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  cache_key TEXT,                  -- shared transcript (transcript_bodies)
  body TEXT,                       -- "Your machine" result: not in the shared cache
  source TEXT,
  chars INTEGER,
  error_code TEXT,
  error TEXT,
  PRIMARY KEY (batch_id, idx)
);
