-- Run before the rollout so a subsequent successful retry cannot overwrite evidence.
-- Counts are candidates for reconciliation, not authority to change usage.
WITH empty AS (
  SELECT b.key, t.created_at
  FROM transcript_bodies b LEFT JOIN transcripts t ON t.key = b.key
  WHERE CASE WHEN json_valid(b.body) THEN
    json_type(b.body, '$.text') = 'text'
    AND trim(json_extract(b.body, '$.text'), char(9,10,11,12,13,32,160)) = ''
  END
)
SELECT r.user_id, strftime('%Y-%m', r.created_at, 'unixepoch') AS period,
       COUNT(DISTINCT e.key) AS empty_keys, COUNT(r.id) AS possible_charges,
       SUM(r.cache_hit) AS cached_retries
FROM empty e LEFT JOIN requests r
  ON r.key = e.key AND r.ok = 1 AND r.created_at >= e.created_at
GROUP BY r.user_id, period;
