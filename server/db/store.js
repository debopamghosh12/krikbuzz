// All SQL for matches, runs and balls. `db` is a pool or a single client.
import { replay } from '../engine/match.js';

export async function findMatch(db, matchId) {
  if (matchId.includes('\0')) return null; // Postgres text cannot hold this character
  const { rows } = await db.query(
    `SELECT id, teams, last_seq,
            COALESCE((SELECT min(seq) FROM balls WHERE match_id = matches.id), last_seq + 1)
              AS oldest_seq
     FROM matches WHERE id = $1`,
    [matchId],
  );
  return rows[0] ?? null;
}

export async function listMatchIds(db) {
  const { rows } = await db.query('SELECT id FROM matches ORDER BY id');
  return rows.map((row) => row.id);
}

// Rebuilds the current run by replaying its balls. A new ball may be stored
// while we read, so everything is limited to the last_seq we started from.
// Returns { id, teams, last_seq, run, state }; run is null before the first ball.
export async function loadMatch(db, { id, teams, last_seq }) {
  const runs = await db.query(
    `SELECT run_id, script_id, start_seq FROM match_runs
     WHERE match_id = $1 AND start_seq <= $2 ORDER BY run_id DESC LIMIT 1`,
    [id, last_seq],
  );
  const run = runs.rows[0] ?? null;
  const balls = await db.query(
    'SELECT delivery FROM balls WHERE match_id = $1 AND seq BETWEEN $2 AND $3 ORDER BY seq',
    [id, run ? run.start_seq : 1, last_seq],
  );
  const state = replay(balls.rows.map((row) => row.delivery), teams);
  return { id, teams, last_seq, run, state };
}

// limit: at most this many balls, or null for all of them.
export async function getBallsSince(db, matchId, since, limit = null) {
  const { rows } = await db.query(
    'SELECT * FROM balls WHERE match_id = $1 AND seq > $2::bigint ORDER BY seq LIMIT $3',
    [matchId, since, limit],
  );
  return rows.map(toBall);
}

// Milliseconds since the newest ball, by the database's clock. Null if none.
export async function getLastBallAge(db, matchId) {
  const { rows } = await db.query(
    `SELECT (extract(epoch FROM clock_timestamp() - created_at) * 1000)::float8 AS age
     FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1`,
    [matchId],
  );
  return rows[0]?.age ?? null;
}

// Stores one ball in one transaction. The match row is locked first, so seq can
// only move from `seq - 1` to `seq`: no gaps and no duplicates.
// `client` must be a single connection. On any error the caller must close it,
// which rolls back whatever was not committed.
export async function saveBall(client, { matchId, seq, run, delivery, outcome, result }) {
  await client.query('BEGIN');
  const { rows } = await client.query('SELECT last_seq FROM matches WHERE id = $1 FOR UPDATE', [
    matchId,
  ]);
  if (rows[0].last_seq !== seq - 1) {
    await client.query('ROLLBACK');
    throw new Error(`Expected last_seq ${seq - 1} but the database has ${rows[0].last_seq}`);
  }

  if (run.start_seq === seq) {
    await client.query(
      'INSERT INTO match_runs (match_id, run_id, script_id, start_seq) VALUES ($1, $2, $3, $4)',
      [matchId, run.run_id, run.script_id, seq],
    );
  }
  const inserted = await client.query(
    `INSERT INTO balls (match_id, seq, run_id, innings, "over", delivery, outcome)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [matchId, seq, run.run_id, outcome.innings, outcome.over, delivery, outcome],
  );
  if (result) {
    await client.query('UPDATE match_runs SET result = $3 WHERE match_id = $1 AND run_id = $2', [
      matchId, run.run_id, result,
    ]);
  }
  await client.query('UPDATE matches SET last_seq = $2 WHERE id = $1', [matchId, seq]);
  await client.query('COMMIT');
  return toBall(inserted.rows[0]);
}

// Deletes balls from before `firstRunToKeep`. match_runs rows are never deleted.
export async function deleteBallsBefore(db, matchId, firstRunToKeep) {
  await db.query(
    `DELETE FROM balls WHERE match_id = $1
     AND seq < (SELECT start_seq FROM match_runs WHERE match_id = $1 AND run_id = $2)`,
    [matchId, firstRunToKeep],
  );
}

// The SPEC B2 ball, used by the API and the simulator's events.
function toBall({ seq, match_id, run_id, outcome, created_at }) {
  return { type: 'ball', seq, match_id, run_id, ...outcome, created_at };
}
