// All SQL for innings summaries. The lines themselves are cached in the same
// table as commentary lines, see commentary.js.

// Every ball of one run: what the engine needs to replay it, and what came of it.
export async function getRunBalls(db, matchId, runId) {
  const { rows } = await db.query(
    'SELECT delivery, outcome FROM balls WHERE match_id = $1 AND run_id = $2 ORDER BY seq',
    [matchId, runId],
  );
  return rows;
}

// Returns false if there already was one: during a deploy another server may be faster.
export async function saveSummary(db, matchId, summary) {
  const { rowCount } = await db.query(
    `INSERT INTO innings_summaries (match_id, run_id, innings, summary) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING`,
    [matchId, summary.run_id, summary.innings, summary],
  );
  return rowCount === 1;
}

export async function replaceSummary(db, matchId, summary) {
  await db.query(
    'UPDATE innings_summaries SET summary = $4 WHERE match_id = $1 AND run_id = $2 AND innings = $3',
    [matchId, summary.run_id, summary.innings, summary],
  );
}

// The summaries of the current run, innings 1 first.
export async function getSummaries(db, matchId) {
  const { rows } = await db.query(
    `SELECT summary FROM innings_summaries
     WHERE match_id = $1 AND run_id = (SELECT max(run_id) FROM match_runs WHERE match_id = $1)
     ORDER BY innings`,
    [matchId],
  );
  return rows.map((row) => row.summary);
}
