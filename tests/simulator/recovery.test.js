// Failures must leave no gap, no duplicate, and the same match.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { findMatch, loadMatch } from '../../server/db/store.js';
import { playDelivery } from '../../server/simulator/play.js';
import { createCommitDropper } from '../helpers/commit-dropper.js';
import { createMigratedDatabase } from '../helpers/db.js';
import {
  expectUnbrokenMatch, expectedDeliveries, lastSeq, oneTo, startSimulator, waitFor, waitForSeq,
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

it('a failed write is retried', async () => {
  await db.pool.query(`
    CREATE FUNCTION fail() RETURNS trigger AS $$ BEGIN RAISE 'disk full'; END $$ LANGUAGE plpgsql;
    CREATE TRIGGER fail_at_20 BEFORE INSERT ON balls
      FOR EACH ROW WHEN (NEW.seq = 20) EXECUTE FUNCTION fail();
  `);
  const simulator = start();
  await waitForSeq(db, 19);
  await new Promise((resolve) => setTimeout(resolve, 600)); // long enough to fail more than once
  expect(await lastSeq(db)).toBe(19);

  await db.pool.query('DROP TRIGGER fail_at_20 ON balls');
  await waitForSeq(db, 40);
  await simulator.stop();
  expect(simulator.emitted).toEqual(oneTo(await lastSeq(db)));
  await expectUnbrokenMatch(db);
});

it('a commit whose reply is lost is neither repeated nor left out of the events', async () => {
  const proxy = await createCommitDropper(db.url);
  const simulator = start({ url: proxy.url });
  await waitForSeq(db, 20);
  proxy.dropNextCommitReply();
  await waitFor(() => proxy.droppedCount() === 1, 'the dropped reply');
  await waitForSeq(db, (await lastSeq(db)) + 20);
  await simulator.stop();
  proxy.close();
  expect(simulator.emitted).toEqual(oneTo(await lastSeq(db)));
  await expectUnbrokenMatch(db);
});

it('a dropped connection is replaced', async () => {
  const simulator = start();
  await waitForSeq(db, 20);
  const { rowCount } = await db.pool.query(`
    SELECT pg_terminate_backend(pid) FROM pg_locks
    WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
  `);
  expect(rowCount).toBe(1);
  await waitForSeq(db, (await lastSeq(db)) + 20);
  await simulator.stop();
  await expectUnbrokenMatch(db);
});

it('a ball stored by someone else makes it reload', async () => {
  const simulator = start({ tickMs: 300 });
  await waitForSeq(db, 3);
  // Holding the match row makes sure that we store the next ball, not the simulator.
  const other = await db.pool.connect();
  await other.query('BEGIN');
  await other.query("SELECT 1 FROM matches WHERE id = 'demo' FOR UPDATE");
  const match = await loadMatch(other, await findMatch(other, 'demo'));
  const position = match.last_seq;
  const next = (await expectedDeliveries(db, position + 1)).at(-1);
  await playDelivery(other, match, next);
  await other.query('COMMIT');
  other.release();

  await waitForSeq(db, position + 4);
  await simulator.stop();
  expect(simulator.emitted).toEqual(oneTo(await lastSeq(db)));
  await expectUnbrokenMatch(db);
});
