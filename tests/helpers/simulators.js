// Starts simulators for tests and reads what they stored.
import { EventEmitter } from 'node:events';
import { expect } from 'vitest';
import { applyBall, createMatch } from '../../server/engine/match.js';
import { SCRIPT_SEEDS, nextDelivery } from '../../server/simulator/script.js';
import { createSimulator } from '../../server/simulator/simulator.js';

// Returns the simulator with `emitted`: the seq of every ball it announced.
export function startSimulator(db, { url = db.url, tickMs = 5 } = {}) {
  const events = new EventEmitter();
  const emitted = [];
  events.on('ball', (ball) => emitted.push(ball.seq));
  const simulator = createSimulator({ databaseUrl: url, pool: db.pool, events, tickMs });
  simulator.start();
  return { emitted, events, stop: simulator.stop };
}

export async function waitFor(condition, what, timeoutMs = 25_000) {
  const giveUpAt = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > giveUpAt) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export async function lastSeq(db) {
  return (await db.pool.query("SELECT last_seq FROM matches WHERE id = 'demo'")).rows[0].last_seq;
}

export const waitForSeq = (db, seq) =>
  waitFor(async () => (await lastSeq(db)) >= seq, `seq ${seq}`);

export async function storedBalls(db) {
  const { rows } = await db.pool.query("SELECT * FROM balls WHERE match_id = 'demo' ORDER BY seq");
  return rows;
}

// [1, 2, 3 ... n]
export const oneTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

// What script 1 should produce, worked out without any database or restart.
export async function expectedDeliveries(db, count) {
  const { rows } = await db.pool.query("SELECT teams FROM matches WHERE id = 'demo'");
  let state = createMatch(rows[0].teams);
  return oneTo(count).map((_, position) => {
    const delivery = nextDelivery(state, SCRIPT_SEEDS[0], position);
    state = applyBall(state, delivery);
    return delivery;
  });
}

// No gap, no duplicate, and exactly the balls of an uninterrupted match.
export async function expectUnbrokenMatch(db) {
  const balls = await storedBalls(db);
  expect(balls.map((b) => b.seq)).toEqual(oneTo(balls.length));
  expect(balls.length).toBe(await lastSeq(db));
  expect(balls.map((b) => b.delivery)).toEqual(await expectedDeliveries(db, balls.length));
}
