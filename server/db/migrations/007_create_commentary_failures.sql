-- How often the AI wrote a line that we had to reject, by facts hash. After a
-- few times we stop asking and keep the template, to save the daily quota.
CREATE TABLE commentary_failures (
  hash     TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL
);
