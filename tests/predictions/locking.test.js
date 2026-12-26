// When a prediction is accepted, on real Postgres.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPrediction } from '../../server/db/predictions.js';
import { findMatch, loadMatch } from '../../server/db/store.js';
import { playDelivery } from '../../server/simulator/play.js';
import { bowlerFor, delivery, dots } from '../helpers/cricket.js';
import { createMigratedDatabase } from '../helpers/db.js';
import { addFan } from '../helpers/fans.js';
import { JWT_SECRET, createApi } from '../helpers/http.js';
import { startApp } from '../helpers/live-app.js';
import { waitFor } from '../helpers/simulators.js';
import { SHORT_RUN, allOut, playBalls } from '../helpers/stored-match.js';

let db;
let app;
let api;
let asha;
beforeEach(async () => {
  db = await createMigratedDatabase();
  app = await startApp(db.pool, 30_000, JWT_SECRET);
  api = createApi(app.httpUrl);
  asha = await addFan(db.pool, 'Asha');
});
afterEach(async () => {
  await app.server.close();
  await db.drop();
});

const play = (...balls) => playBalls(db.pool, 'demo', balls);
const predict = (innings, over, { bucket = '6-10', fan = asha, id = 'demo' } = {}) =>
  api(`/api/matches/${id}/predictions`, { token: fan?.token, body: { innings, over, bucket } });
const status = async (...args) => (await predict(...args)).status;
const LOCKED = {
  status: 409, body: { error: 'This over is locked. Predict an over that has not started' },
};

it('returns the saved prediction', async () => {
  await play({});
  const { status, body } = await predict(1, 2);
  expect(status).toBe(201);
  const prediction = {
    id: expect.any(Number), match_id: 'demo', run_id: 1, innings: 1, over: 2, bucket: '6-10',
    status: 'pending', runs: null, points: null, created_at: expect.any(String),
  };
  expect(body).toEqual({ prediction });
  expect(await api('/api/matches/demo/predictions/me', { token: asha.token }))
    .toEqual({ status: 200, body: { run_id: 1, predictions: [prediction] } });
  const ravi = await addFan(db.pool, 'Ravi');
  expect((await api('/api/matches/demo/predictions/me', { token: ravi.token })).body.predictions)
    .toEqual([]);
});

it('needs a login, valid input and a known match', async () => {
  expect(await status(1, 2, { fan: null })).toBe(401);
  expect((await api('/api/matches/demo/predictions/me')).status).toBe(401);
  expect(await status(1, 21)).toBe(400);
  expect(await status(1, 2, { bucket: '7' })).toBe(400);
  expect(await status(1, 2, { id: 'nope' })).toBe(404);
  expect((await api('/api/matches/nope/predictions/me', { token: asha.token })).status).toBe(404);
});

it('an over is open until its first delivery, and a wide counts as one', async () => {
  expect(await status(1, 1)).toBe(201); // before the very first ball
  await play(...dots(6));
  expect(await status(1, 2)).toBe(201); // between overs
  expect(await status(1, 3)).toBe(201);
  await play({ extras: { wides: 1 } });
  const ravi = await addFan(db.pool, 'Ravi');
  expect(await predict(1, 2, { fan: ravi })).toEqual(LOCKED);
  expect(await predict(1, 1, { fan: ravi })).toEqual(LOCKED);
  expect(await status(1, 3, { fan: ravi })).toBe(201);
});

it('innings 2 can be predicted during innings 1, and innings 1 not after it ended', async () => {
  await play({});
  expect(await status(2, 1)).toBe(201);
  await play(...allOut.slice(1), {}, allOut[0]); // all out in over 2
  expect((await db.pool.query('SELECT max(innings) AS i, max("over") AS o FROM balls')).rows[0])
    .toEqual({ i: 1, o: 2 });
  expect(await predict(1, 3)).toEqual(LOCKED); // it will never be bowled
  expect(await predict(1, 20)).toEqual(LOCKED);
  expect(await status(2, 2)).toBe(201);
});

it('after the result everything is locked, until the next match starts', async () => {
  await play(...SHORT_RUN);
  for (const [innings, over] of [[1, 1], [1, 20], [2, 1], [2, 2], [2, 20]]) {
    expect(await predict(innings, over)).toEqual(LOCKED);
  }
  await play({});
  expect((await predict(1, 2)).body.prediction.run_id).toBe(2);
});

it('20 identical predictions at once: exactly one succeeds, and it cannot be changed', async () => {
  await play({});
  const answers = await Promise.all(Array.from({ length: 20 }, () => predict(1, 2)));
  expect(answers.map((a) => a.status).sort()).toEqual([201, ...Array(19).fill(409)]);
  expect(await predict(1, 2, { bucket: '11+' })).toEqual({
    status: 409, body: { error: 'You have already predicted this over' },
  });
  expect((await db.pool.query('SELECT bucket FROM predictions')).rows).toEqual([{ bucket: '6-10' }]);
});

it('predictions go one at a time, so together they cannot keep a ball waiting', async () => {
  await play({});
  let open = 0;
  let most = 0;
  const pool = {
    async connect() {
      const client = await db.pool.connect();
      most = Math.max(most, open += 1);
      return {
        query: (...args) => client.query(...args),
        release(err) { open -= 1; client.release(err); },
      };
    },
  };
  const answers = await Promise.all(Array.from({ length: 19 }, (_, i) => createPrediction(pool, {
    matchId: 'demo', userId: asha.id, innings: 1, over: i + 2, bucket: '0-5',
  })));
  expect(answers.every((a) => a.prediction)).toBe(true);
  expect([open, most]).toEqual([0, 1]);
});

it('match ids that cannot exist are a 404', async () => {
  expect(await status(1, 2, { id: '%00' })).toBe(404);
  expect((await api('/api/matches/%00/leaderboard')).status).toBe(404);
});

describe('a prediction racing with the first ball of its over', () => {
  // A connection that stops just before it commits until we let it go on. A ball
  // is one statement that commits by itself, so here it gets a BEGIN and COMMIT.
  async function pausedBeforeCommit() {
    const client = await db.pool.connect();
    let reached;
    let resume;
    const atCommit = new Promise((resolve) => { reached = resolve; });
    const mayGoOn = new Promise((resolve) => { resume = resolve; });
    return {
      atCommit,
      resume,
      async query(text, params) {
        const isBall = text.includes('INSERT INTO balls');
        if (isBall) await client.query('BEGIN');
        const result = text === 'COMMIT' ? null : await client.query(text, params);
        if (!isBall && text !== 'COMMIT') return result;
        reached();
        await mayGoOn;
        await client.query('COMMIT');
        return result;
      },
      release: (err) => client.release(err),
    };
  }

  const someoneWaitsForALock = () => waitFor(async () => {
    const { rows } = await db.pool.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    return rows.length > 0;
  }, 'a query to wait for the lock');

  async function storeNextBall(client) {
    const match = await loadMatch(db.pool, await findMatch(db.pool, 'demo'));
    return playDelivery(client, match, delivery({ bowler: bowlerFor(match.state) }));
  }

  it('the ball is first: the prediction waits for it and is refused', async () => {
    await play(...dots(6));
    const ballClient = await pausedBeforeCommit();
    const ball = storeNextBall(ballClient); // the first ball of over 2
    await ballClient.atCommit;

    const late = predict(1, 2); // at this moment nobody else can see the ball
    await someoneWaitsForALock();
    ballClient.resume();
    await ball;
    ballClient.release();
    expect(await late).toEqual(LOCKED);
    expect((await db.pool.query('SELECT 1 FROM predictions')).rowCount).toBe(0);
  });

  it('the prediction is first: the ball waits for it, and it is accepted', async () => {
    await play(...dots(6));
    const fanClient = await pausedBeforeCommit();
    const prediction = createPrediction({ connect: async () => fanClient }, {
      matchId: 'demo', userId: asha.id, innings: 1, over: 2, bucket: '0-5',
    });
    await fanClient.atCommit;

    const ballClient = await db.pool.connect();
    let ballStored = false;
    const ball = storeNextBall(ballClient).then(() => { ballStored = true; });
    await someoneWaitsForALock();
    expect(ballStored).toBe(false);
    fanClient.resume();
    expect((await prediction).prediction).toMatchObject({ over: 2, status: 'pending' });
    await ball;
    ballClient.release();
    expect(ballStored).toBe(true);
  });
});
