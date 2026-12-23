CREATE TABLE matches (
  id         TEXT PRIMARY KEY,
  teams      JSONB NOT NULL,              -- [{ name, players: [11 names] }, ...]
  last_seq   INTEGER NOT NULL DEFAULT 0,  -- seq of the newest ball, never reset
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row each time a match is played. The demo match loops for ever.
CREATE TABLE match_runs (
  match_id   TEXT NOT NULL REFERENCES matches (id),
  run_id     INTEGER NOT NULL,            -- 1, 2, 3 ... within the match
  script_id  INTEGER NOT NULL,
  start_seq  INTEGER NOT NULL,            -- seq of the run's first ball
  result     JSONB,                       -- NULL until the run ends
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, run_id)
);

CREATE TABLE balls (
  match_id   TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  run_id     INTEGER NOT NULL,
  innings    INTEGER NOT NULL,
  "over"     INTEGER NOT NULL,
  delivery   JSONB NOT NULL,              -- what happened: the engine's input
  outcome    JSONB NOT NULL,              -- the ball as the API shows it (SPEC B2)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, run_id) REFERENCES match_runs (match_id, run_id)
);
