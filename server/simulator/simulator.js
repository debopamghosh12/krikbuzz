// Bowls one ball every tick, for ever.
//
// It uses one dedicated database connection, which both holds the advisory lock
// and writes the balls. So losing the connection means losing the lock and the
// ability to write at the same moment. After any error there is one way back:
// close the connection, open a new one, take the lock, reload from the database.
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  deleteBallsBefore, findMatch, getBallsSince, getLastBallAge, loadMatch,
} from '../db/store.js';
import { playDelivery, withActiveRun } from './play.js';
import { SCRIPT_SEEDS, nextDelivery } from './script.js';

const SIMULATOR_LOCK_ID = 715002;
const LOCK_RETRY_MS = 1_000;
const OLD_RUNS_TO_KEEP = 5; // besides the current one

// events: an EventEmitter that gets a 'ball' event for each stored ball, also for
// balls stored by another server while this one waits for the lock.
export function createSimulator({ databaseUrl, pool, events, tickMs, matchId = 'demo' }) {
  const stopping = new AbortController();
  let client = null; // the dedicated connection
  let match = null; // set only while we hold the lock
  let nextTickAt = 0; // on the performance.now() clock
  let lastEmittedSeq = null;
  let failures = 0; // in a row
  let loop = Promise.resolve();
  let cleanup = Promise.resolve();

  // One loop, one step at a time, so ticks can never overlap.
  async function run() {
    while (!stopping.signal.aborted) {
      try {
        client ??= await connect(databaseUrl, tickMs);
        if (!match) {
          if (!(await tryLock(client))) {
            // Another server is bowling, as during a deploy. Our clients need
            // its balls too, so announce whatever it has stored.
            await announceStoredBalls();
            await sleep(LOCK_RETRY_MS);
            continue;
          }
          await loadFromDatabase();
        }
        await sleep(nextTickAt - performance.now());
        if (stopping.signal.aborted) break;
        await tick();
        failures = 0;
      } catch (err) {
        console.error('Simulator error, will retry:', err.message || err.code);
        await letGo();
        failures += 1;
        await sleep(Math.min(LOCK_RETRY_MS, 125 * 2 ** failures));
      }
    }
    await letGo();
  }

  async function loadFromDatabase() {
    // Includes our own last ball, if its commit succeeded but the reply was lost.
    await announceStoredBalls();
    const loaded = await loadMatch(client, await findStoredMatch());

    // Keep the rhythm of the balls already stored. If we are late, bowl now,
    // but only one ball: missed ticks are not made up.
    const age = (await getLastBallAge(client, matchId)) ?? tickMs;
    nextTickAt = performance.now() + Math.max(0, tickMs - age);

    match = loaded;
    console.log(`Simulator has the lock, continuing after seq ${match.last_seq}`);
  }

  async function findStoredMatch() {
    const row = await findMatch(client, matchId);
    if (!row) throw new Error(`Match ${matchId} does not exist`);
    return row;
  }

  // Emits every stored ball that has not been emitted here yet. The first call
  // only notes where the match is.
  async function announceStoredBalls() {
    if (lastEmittedSeq === null) {
      lastEmittedSeq = (await findStoredMatch()).last_seq;
      return;
    }
    for (const ball of await getBallsSince(client, matchId, lastEmittedSeq)) emit(ball);
  }

  async function tick() {
    const active = withActiveRun(match);
    const { run_id, script_id, start_seq } = active.run;
    const position = match.last_seq + 1 - start_seq;
    const delivery = nextDelivery(active.state, SCRIPT_SEEDS[script_id - 1], position);

    const played = await playDelivery(client, active, delivery);
    match = played.match;
    emit(played.ball);
    if (position === 0) deleteOldBalls(run_id);

    // Add to the planned time, not the current time, so small delays do not
    // build up. If we are a whole tick late, restart the schedule from now.
    nextTickAt = Math.max(nextTickAt + tickMs, performance.now());
  }

  function emit(ball) {
    lastEmittedSeq = ball.seq;
    events.emit('ball', ball);
  }

  // Not awaited by the tick, and on the pool, so it cannot delay a ball. If it
  // fails, the next run's cleanup removes these balls too.
  function deleteOldBalls(currentRunId) {
    cleanup = deleteBallsBefore(pool, matchId, currentRunId - OLD_RUNS_TO_KEEP).catch((err) =>
      console.error('Could not delete old balls:', err.message));
  }

  // Closing the connection releases the lock and rolls back unfinished work.
  async function letGo() {
    const closing = client?.end().catch(() => {});
    client = null;
    match = null;
    // Closing can hang if the network is gone, so do not wait for ever.
    if (closing) await Promise.race([closing, delay(1_000, undefined, { ref: false })]);
  }

  // Ends early, without an error, when stop() is called.
  async function sleep(ms) {
    if (ms <= 0) return;
    await delay(ms, undefined, { signal: stopping.signal }).catch(() => {});
  }

  return {
    start() {
      loop = run();
    },
    // Resolves once the current write has finished and the lock is released.
    async stop() {
      stopping.abort();
      await loop;
      await cleanup;
    },
  };
}

async function connect(databaseUrl, tickMs) {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
  });
  // Without a listener a dropped connection would crash the process. The next
  // query on this client fails, and that starts the recovery.
  client.on('error', (err) => console.error('Simulator connection lost:', err.message));
  try {
    await client.connect();
    // If this server freezes or vanishes without closing the connection,
    // Postgres ends the session itself, and another server can take the lock.
    const idleLimitMs = tickMs + 10_000;
    await client.query(`SET idle_session_timeout = ${idleLimitMs}`);
    await client.query(`SET idle_in_transaction_session_timeout = ${idleLimitMs}`);
    return client;
  } catch (err) {
    client.end().catch(() => {});
    throw err;
  }
}

async function tryLock(client) {
  const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [
    SIMULATOR_LOCK_ID,
  ]);
  return rows[0].locked;
}
