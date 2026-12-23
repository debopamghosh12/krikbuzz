// Several simulators, match loops and retention.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createServer } from '../../server/server.js';
import { buildScorecard } from '../../server/engine/match.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { lastSeq, oneTo, startSimulator, storedBalls, waitFor, waitForSeq } from '../helpers/simulators.js';
import { SHORT_RUN, playBalls } from '../helpers/stored-match.js';

let db;
beforeEach(async () => {
  db = await createMigratedDatabase();
});
afterEach(() => db.drop());

const getRuns = async () =>
  (await db.pool.query('SELECT * FROM match_runs ORDER BY run_id')).rows;

it('two simulators make no duplicates, and one takes over from the other', async () => {
  const both = [startSimulator(db), startSimulator(db)];
  await waitForSeq(db, 50);
  const holder = both.find((s) => s.emitted.length > 0);
  const standby = both.find((s) => s !== holder);
  expect(standby.emitted).toEqual([]);

  await holder.stop();
  const handover = await lastSeq(db);
  await waitForSeq(db, handover + 50);
  await standby.stop();

  expect(standby.emitted[0]).toBe(handover + 1);
  expect([...holder.emitted, ...standby.emitted]).toEqual(oneTo(await lastSeq(db)));
  expect((await storedBalls(db)).map((b) => b.seq)).toEqual(oneTo(await lastSeq(db)));
});

it('seq continues when the match loops, with the next script', async () => {
  const simulator = startSimulator(db, { tickMs: 1 });
  await waitFor(async () => (await getRuns()).length === 2, 'run 2');
  await waitForSeq(db, (await lastSeq(db)) + 10);
  await simulator.stop();

  const balls = await storedBalls(db);
  expect(balls.map((b) => b.seq)).toEqual(oneTo(balls.length));
  const [first, second] = await getRuns();
  const firstRunBalls = balls.filter((b) => b.run_id === 1).length;
  expect(first).toMatchObject({ run_id: 1, script_id: 1, start_seq: 1 });
  expect(first.result.text).toMatch(/won by|tied/);
  expect(second).toMatchObject({
    run_id: 2, script_id: 2, start_seq: firstRunBalls + 1, result: null,
  });
  expect(balls[firstRunBalls].outcome).toMatchObject({ innings: 1, over: 1, delivery: 1 });
});

it('script 12 is followed by script 1', async () => {
  await playBalls(db.pool, 'demo', Array(13).fill(SHORT_RUN).flat());
  expect((await getRuns()).map((r) => r.script_id)).toEqual([...oneTo(12), 1]);
});

it('a new run deletes balls older than the 5 runs before it', async () => {
  await playBalls(db.pool, 'demo', Array(7).fill(SHORT_RUN).flat()); // runs 1 to 7, seq 1 to 77
  const server = createServer({ wsPingIntervalMs: 30_000 }, db.pool);
  const url = `http://localhost:${await server.listen(0)}/api/matches/demo`;
  const getJson = async (path) => (await fetch(url + path)).json();
  expect((await getJson('')).oldest_seq).toBe(1);

  // The simulator starts run 8, which should leave runs 3 to 8.
  const simulator = startSimulator(db);
  await waitForSeq(db, 90);
  await simulator.stop();

  const balls = await storedBalls(db);
  expect([...new Set(balls.map((b) => b.run_id))]).toEqual([3, 4, 5, 6, 7, 8]);
  expect(balls.map((b) => b.seq)).toEqual(oneTo(await lastSeq(db)).slice(22));
  expect(await getRuns()).toHaveLength(8);

  const detail = await getJson('');
  expect(detail).toMatchObject({ run_id: 8, run_start_seq: 78, oldest_seq: 23 });
  const { rows } = await db.pool.query('SELECT teams FROM matches');
  const current = balls.filter((b) => b.run_id === 8).map((b) => b.delivery);
  expect(detail).toMatchObject(buildScorecard(current, rows[0].teams));
  expect((await getJson('/balls?since=0')).balls[0].seq).toBe(23);
  await server.close();
});
