CREATE TABLE predictions (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches (id),
  run_id     INTEGER NOT NULL,
  innings    INTEGER NOT NULL CHECK (innings IN (1, 2)),
  "over"     INTEGER NOT NULL CHECK ("over" BETWEEN 1 AND 20),
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bucket     TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points     INTEGER,                     -- NULL until the over is scored
  runs       INTEGER,                     -- the over's runs; stays NULL if it was never bowled
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, run_id, innings, "over", user_id)
);

-- Finding what still has to be scored must stay fast as the table grows.
CREATE INDEX predictions_unscored ON predictions (match_id) WHERE points IS NULL;
