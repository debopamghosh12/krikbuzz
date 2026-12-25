// All SQL for predictions and the leaderboard.
import { WICKETS_PER_INNINGS } from '../engine/match.js';
import { BUCKETS, pointsFor } from '../predictions/rules.js';
import { createQueue } from '../queue.js';

// Many predictions at once hold their shared locks in an unbroken chain, and
// the next ball has to wait for all of them: we measured 0.7 s at 0.1 CPU. One
// at a time, the ball waits for one at most.
const oneAtATime = createQueue(200);

// Returns { prediction }, or { problem: 'unknown_match' | 'locked' | 'duplicate' }.
//
// The lock check and the insert are one transaction that holds the match row
// FOR SHARE. saveBall takes the same row FOR UPDATE, so the two cannot overlap:
// either we commit before the over's first ball is stored, or we wait for that
// ball, see it and refuse.
export async function createPrediction(pool, { matchId, userId, innings, over, bucket }) {
  if (matchId.includes('\0')) return { problem: 'unknown_match' }; // Postgres text cannot hold this
  return oneAtATime(() => inTransaction(pool, (client) =>
    checkAndInsert(client, { matchId, userId, innings, over, bucket })));
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  let failure;
  try {
    await client.query('BEGIN');
    const answer = await work(client);
    await client.query('COMMIT');
    return answer;
  } catch (err) {
    failure = err;
    throw err;
  } finally {
    client.release(failure); // after an error this closes the connection, which rolls back
  }
}

async function checkAndInsert(client, { matchId, userId, innings, over, bucket }) {
  const matches = await client.query('SELECT last_seq FROM matches WHERE id = $1 FOR SHARE', [
    matchId,
  ]);
  if (matches.rows.length === 0) return { problem: 'unknown_match' };

  // A separate query, so that it sees a ball we may just have waited for.
  const balls = await client.query(
    `SELECT b.run_id, b.innings, b."over", r.result IS NOT NULL AS match_over,
            (b.outcome->'score'->>'wickets')::int AS wickets
     FROM balls b JOIN match_runs r USING (match_id, run_id)
     WHERE b.match_id = $1 AND b.seq = $2`,
    [matchId, matches.rows[0].last_seq],
  );
  const latest = balls.rows[0] ?? null; // null before the very first ball
  if (isLocked(latest, innings, over)) return { problem: 'locked' };

  const { rows } = await client.query(
    `INSERT INTO predictions (match_id, run_id, innings, "over", user_id, bucket)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING *`,
    [matchId, latest?.run_id ?? 1, innings, over, userId, bucket],
  );
  return rows.length > 0 ? { prediction: toPrediction(rows[0]) } : { problem: 'duplicate' };
}

function isLocked(latest, innings, over) {
  if (!latest) return false;
  if (latest.match_over || innings < latest.innings) return true;
  if (innings > latest.innings) return false;
  // All out: the overs left in this innings will never be bowled.
  return over <= latest.over || latest.wickets === WICKETS_PER_INNINGS;
}

export async function getUserPredictions(db, matchId, runId, userId) {
  const { rows } = await db.query(
    `SELECT * FROM predictions WHERE match_id = $1 AND run_id = $2 AND user_id = $3
     ORDER BY innings, "over"`,
    [matchId, runId, userId],
  );
  return rows.map(toPrediction);
}

// The run of the newest ball, or 1 before the first ball. Null if the match is
// unknown.
export async function getCurrentRunId(db, matchId) {
  if (matchId.includes('\0')) return null;
  const { rows } = await db.query(
    `SELECT COALESCE((SELECT max(run_id) FROM match_runs WHERE match_id = matches.id), 1) AS run_id
     FROM matches WHERE id = $1`,
    [matchId],
  );
  return rows[0]?.run_id ?? null;
}

// ---- Scoring ----

// position: { match_id, run_id, innings, over, finished }. An over is finished
// if it comes before this position, or if the whole match is finished.
const IS_FINISHED = '(run_id < $2 OR $5 OR (innings, "over") < ($3, $4))';
const toParams = ({ match_id, run_id, innings, over, finished }) =>
  [match_id, run_id, innings, over, finished];

// Finished overs that still have unscored predictions, with the runs made in
// each. runs is null for an over that was never bowled.
export async function findUnscoredOvers(db, position) {
  const { rows } = await db.query(
    `SELECT run_id, innings, "over",
            (SELECT sum((b.outcome->>'runs')::int)::int FROM balls b
             WHERE b.match_id = $1 AND b.run_id = p.run_id
               AND b.innings = p.innings AND b."over" = p."over") AS runs
     FROM (SELECT DISTINCT run_id, innings, "over" FROM predictions
           WHERE match_id = $1 AND points IS NULL AND ${IS_FINISHED}) p`,
    toParams(position),
  );
  return rows;
}

// Changes only predictions that have no points yet, so it is safe to repeat.
export async function scoreOver(db, matchId, { run_id, innings, over, runs }) {
  const points = BUCKETS.map((bucket) => (runs === null ? 0 : pointsFor(bucket, runs)));
  await db.query(
    `UPDATE predictions SET runs = $5, points = scored.points
     FROM unnest($6::text[], $7::int[]) AS scored (bucket, points)
     WHERE match_id = $1 AND run_id = $2 AND innings = $3 AND "over" = $4
       AND predictions.bucket = scored.bucket AND predictions.points IS NULL`,
    [matchId, run_id, innings, over, runs, BUCKETS, points],
  );
}

// The newest finished over of the current run: { innings, over, runs }, or null.
export async function getLastFinishedOver(db, position) {
  const { rows } = await db.query(
    `SELECT innings, "over", sum((outcome->>'runs')::int)::int AS runs FROM balls
     WHERE match_id = $1 AND run_id = $2 AND ${IS_FINISHED}
     GROUP BY innings, "over" ORDER BY innings DESC, "over" DESC LIMIT 1`,
    toParams(position),
  );
  return rows[0] ?? null;
}

// runId: one run, or null for all of them. Only scored predictions count, and
// overs that were never bowled do not. Equal points share a rank.
export async function getLeaderboard(db, matchId, { runId = null, limit }) {
  const { rows } = await db.query(
    `SELECT rank() OVER (ORDER BY sum(p.points) DESC)::int AS rank, p.user_id, u.name,
            sum(p.points)::int AS points,
            (count(*) FILTER (WHERE p.points = 10))::int AS correct,
            count(*)::int AS predictions
     FROM predictions p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1 AND ($2::int IS NULL OR p.run_id = $2) AND p.runs IS NOT NULL
     GROUP BY p.user_id, u.name ORDER BY rank, p.user_id LIMIT $3`,
    [matchId, runId, limit],
  );
  return rows;
}

function toPrediction({ id, match_id, run_id, innings, over, bucket, points, runs, created_at }) {
  let status = 'pending';
  if (points !== null) status = runs === null ? 'void' : 'scored';
  return { id, match_id, run_id, innings, over, bucket, status, runs, points, created_at };
}
