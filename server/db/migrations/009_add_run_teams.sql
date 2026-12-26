-- Both teams of a run, in batting order, as in matches.teams. Saved with the
-- run's first ball. NULL means the run uses the teams of matches.teams. It must
-- stay nullable: during a deploy the old server may still start a run without it.
ALTER TABLE match_runs ADD COLUMN teams JSONB;
