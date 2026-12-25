-- Scheduler lease, last reviewed UTC day and active GitHub incident numbers only.
CREATE TABLE IF NOT EXISTS monitor_state (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
