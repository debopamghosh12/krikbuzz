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
import { playDelivery, positionOf, withActiveRun } from './play.js';
import { SCRIPT_SEEDS, nextDelivery } from './script.js';

const SIMULATOR_LOCK_ID = 715002;
const LOCK_RETRY_MS = 1_000;
const OLD_RUNS_TO_KEEP = 5; // besides the current one
const WARNING_MS = 150; // how long before a ball 'ball_soon' comes

// events: an EventEmitter that gets a 'ball' event for each stored ball, also for
// balls stored by another server while this one waits for the lock.
// While holding the lock it also emits 'over_end', with positionOf(match), after
// the ball that ends an over, and once on taking the lock, in case the previous
// server stopped before anyone could react to its last over. 'bowled', with the
// same position, comes after every ball in the same way. 'lock_lost' says that
// another server may be bowling now. 'ball_soon' comes shortly before each ball,
// so that other work can make room for it.
// teamVariety: see withActiveRun.
export function createSimulator({
  databaseUrl, pool, events, tickMs, matchId = 'demo', teamVariety = true,
}) {
  let stopped = false;
  let wakeUp = () => {}; // ends the current sleep early
  const extraBalls = []; // requests from bowlNow: { count, balls, resolve }
  let client = null; // the dedicated connection
  let match = null; // set only while we hold the lock
  let nextTickAt = 0; // on the performance.now() clock
  let lastEmittedSeq = null;
  let failures = 0; // in a row
  let loop = Promise.resolve();
  let cleanup = Promise.resolve();

  // One loop, one step at a time, so ticks can never overlap.
  async function run() {
    while (!stopped) {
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
        if (extraBalls.length === 0) await sleep(nextTickAt - WARNING_MS - performance.now());
        if (stopped) break;
        events.emit('ball_soon');
        if (extraBalls.length === 0) await sleep(nextTickAt - performance.now());
        if (stopped) break;
        if (extraBalls.length > 0) await bowlExtraBall();
        else await tick();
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
    if (match.run) {
      events.emit('over_end', positionOf(match));
      events.emit('bowled', positionOf(match));
    }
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
    await bowl();
    // Add to the planned time, not the current time, so small delays do not
    // build up. If we are a whole tick late, restart the schedule from now.
    nextTickAt = Math.max(nextTickAt + tickMs, performance.now());
  }

  // One ball of the oldest request. The regular schedule does not change.
  async function bowlExtraBall() {
    const [request] = extraBalls;
    request.balls.push(await bowl());
    if (request.balls.length === request.count) {
      extraBalls.shift();
      request.resolve(request.balls);
    }
  }

  async function bowl() {
    const active = withActiveRun(match, teamVariety);
    const { run_id, script_id, start_seq } = active.run;
    const position = match.last_seq + 1 - start_seq;
    const delivery = nextDelivery(active.state, SCRIPT_SEEDS[script_id - 1], position);

    const played = await playDelivery(client, active, delivery);
    match = played.match;
    emit(played.ball);
    if (hasMovedOn(positionOf(match), played.ball)) events.emit('over_end', positionOf(match));
    events.emit('bowled', positionOf(match));
    if (position === 0) deleteOldBalls(run_id);
    return played.ball;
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
    if (match) events.emit('lock_lost');
    const closing = client?.end().catch(() => {});
    client = null;
    match = null;
    for (const request of extraBalls.splice(0)) request.resolve(null);
    // Closing can hang if the network is gone, so do not wait for ever.
    if (closing) await Promise.race([closing, delay(1_000, undefined, { ref: false })]);
  }

  // Ends early when wakeUp() is called.
  async function sleep(ms) {
    if (ms <= 0 || stopped) return;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  return {
    matchId,
    start() {
      loop = run();
    },
    // Bowls `count` balls as soon as possible and resolves with them. Resolves
    // with null if this server does not hold the lock, or loses it on the way.
    async bowlNow(count) {
      if (!match || stopped) return null;
      return new Promise((resolve) => {
        extraBalls.push({ count, balls: [], resolve });
        wakeUp();
      });
    },
    // Resolves once the current write has finished and the lock is released.
    async stop() {
      stopped = true;
      wakeUp();
      await loop;
      await cleanup;
    },
  };
}

// Did this ball end its over?
function hasMovedOn({ innings, over, finished }, ball) {
  return finished || innings !== ball.innings || over !== ball.over;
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
