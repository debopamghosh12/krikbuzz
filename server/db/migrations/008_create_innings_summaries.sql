-- The summary of a finished innings, as the API returns it. One per innings.
CREATE TABLE innings_summaries (
  match_id TEXT NOT NULL,
  run_id   INTEGER NOT NULL,
  innings  SMALLINT NOT NULL CHECK (innings IN (1, 2)),
  summary  JSONB NOT NULL,
  PRIMARY KEY (match_id, run_id, innings),
  FOREIGN KEY (match_id, run_id) REFERENCES match_runs (match_id, run_id)
);
