-- Run only after review and deployment. Check the actual body each time so a
-- successful retry is protected. Never modify requests or account balances.
DELETE FROM transcripts WHERE key IN (
  SELECT key FROM transcript_bodies WHERE CASE WHEN json_valid(body) THEN
    json_type(body, '$.text') = 'text'
    AND trim(json_extract(body, '$.text'), char(9,10,11,12,13,32,160)) = ''
  END
);
DELETE FROM transcript_bodies WHERE CASE WHEN json_valid(body) THEN
  json_type(body, '$.text') = 'text'
  AND trim(json_extract(body, '$.text'), char(9,10,11,12,13,32,160)) = ''
END;
