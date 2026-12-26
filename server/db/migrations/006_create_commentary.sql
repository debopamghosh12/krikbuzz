-- One line per ball. It goes away with its ball.
CREATE TABLE commentary (
  match_id TEXT NOT NULL,
  seq      INTEGER NOT NULL,
  text     TEXT NOT NULL,
  source   TEXT NOT NULL CHECK (source IN ('ai', 'template')),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls (match_id, seq) ON DELETE CASCADE
);

-- AI lines that passed our checks, by a hash of the ball's facts. The 12 match
-- scripts repeat, so later runs find their lines here and need no AI.
CREATE TABLE commentary_cache (
  hash       TEXT PRIMARY KEY,
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
