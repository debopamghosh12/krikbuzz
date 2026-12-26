// SQL for finished runs. It only reads.

// A run is over when a later one has started, so the current run is never here,
// not even with its result. It counts only if all its balls are stored: from its
// start_seq up to the next run's. Everything is read in one statement, so runs
// that are being deleted at the same moment are either complete or not there.
//
// Only the newest runs are looked at: match_runs keeps a row for ever, but older
// ones have no balls. The score of an innings is on its last ball.
const FINISHED_RUNS = `
  WITH newest AS (
    SELECT * FROM match_runs WHERE match_id = $1 ORDER BY run_id DESC LIMIT 10
  ), runs AS (
    SELECT *, lead(start_seq) OVER (ORDER BY run_id) AS next_start_seq FROM newest
  )
  SELECT runs.run_id, COALESCE(runs.teams, matches.teams) AS teams, runs.result,
         runs.start_seq, runs.next_start_seq, played.first, played.second, played.finished_at
  FROM matches LEFT JOIN (runs CROSS JOIN LATERAL (
    SELECT count(*) AS stored,
           (array_agg(outcome->'score' ORDER BY seq DESC) FILTER (WHERE innings = 1))[1] AS first,
           (array_agg(outcome->'score' ORDER BY seq DESC) FILTER (WHERE innings = 2))[1] AS second,
           (array_agg(created_at ORDER BY seq DESC))[1] AS finished_at
    FROM balls WHERE match_id = $1 AND seq >= runs.start_seq AND seq < runs.next_start_seq
  ) AS played) ON runs.result IS NOT NULL AND played.stored = runs.next_start_seq - runs.start_seq
  WHERE matches.id = $1
  ORDER BY runs.run_id DESC LIMIT $2`;

// Newest first. Returns null for an unknown match. teams have their players.
export async function getFinishedRuns(db, matchId, limit) {
  if (matchId.includes('\0')) return null; // Postgres text cannot hold this character
  const { rows } = await db.query(FINISHED_RUNS, [matchId, limit]);
  if (rows.length === 0) return null;
  return rows.filter((row) => row.run_id !== null); // one empty row: a match without any
}

// What happened on each ball of a finished run, or null if some are gone.
export async function getRunDeliveries(db, matchId, { start_seq: from, next_start_seq: end }) {
  const { rows } = await db.query(
    'SELECT delivery FROM balls WHERE match_id = $1 AND seq >= $2 AND seq < $3 ORDER BY seq',
    [matchId, from, end],
  );
  return rows.length === end - from ? rows.map((row) => row.delivery) : null;
}
