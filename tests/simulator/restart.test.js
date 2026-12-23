// Stopping, restarting and falling behind.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createMigratedDatabase } from '../helpers/db.js';
import {
  expectUnbrokenMatch, lastSeq, startSimulator, storedBalls, waitForSeq,
} from '../helpers/simulators.js';

let db;
let simulators;
beforeEach(async () => {
  db = await createMigratedDatabase();
  simulators = [];
});
afterEach(async () => {
  await Promise.all(simulators.map((s) => s.stop()));
  await db.drop();
});

function start(options) {
  const simulator = startSimulator(db, options);
  simulators.push(simulator);
  return simulator;
}

it('a restart mid-over continues the same match', async () => {
  const first = start();
  await waitForSeq(db, 100);
  await first.stop();

  // Bowl single balls until we really are in the middle of an over.
  let last = (await storedBalls(db)).at(-1);
  while (last.outcome.score.overs.endsWith('.0')) {
    const extra = start();
    await waitForSeq(db, last.seq + 1);
    await extra.stop();
    last = (await storedBalls(db)).at(-1);
  }

  const second = start();
  await waitForSeq(db, last.seq + 60);
  await second.stop();
  expect(second.emitted[0]).toBe(last.seq + 1);
  await expectUnbrokenMatch(db);
});

it('stop finishes the write and releases the lock', async () => {
  const simulator = start();
  await waitForSeq(db, 10);
  await simulator.stop();
  const stoppedAt = await lastSeq(db);
  expect(simulator.emitted.at(-1)).toBe(stoppedAt);
  const { rows } = await db.pool.query('SELECT pg_try_advisory_lock(715002) AS free');
  expect(rows[0].free).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await lastSeq(db)).toBe(stoppedAt);
});

it('no burst of balls after the database was stuck', async () => {
  const simulator = start({ tickMs: 200 });
  await waitForSeq(db, 2);
  const blocker = await db.pool.connect();
  await blocker.query('BEGIN');
  await blocker.query("SELECT 1 FROM matches WHERE id = 'demo' FOR UPDATE");
  await new Promise((resolve) => setTimeout(resolve, 2_000)); // 10 ticks
  const before = simulator.emitted.length;
  await blocker.query('COMMIT');
  blocker.release();
  await new Promise((resolve) => setTimeout(resolve, 700));
  // The stuck ball, one straight after it, then one every 200 ms.
  const after = simulator.emitted.length - before;
  expect(after).toBeGreaterThanOrEqual(3);
  expect(after).toBeLessThanOrEqual(5);
});
