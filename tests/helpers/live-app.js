// A running server plus full control over when balls are stored and announced.
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { getBallsSince } from '../../server/db/store.js';
import { createServer } from '../../server/server.js';
import { aiSettings } from './fake-ai.js';
import { waitFor } from './simulators.js';

// Quickly stores `count` more balls for the demo match, without announcing
// them. Their cricket content is made up: the hub only passes it on.
export async function storeBalls(pool, count) {
  await pool.query(`
    INSERT INTO match_runs (match_id, run_id, script_id, start_seq) VALUES ('demo', 1, 1, 1)
    ON CONFLICT DO NOTHING`);
  const { rows } = await pool.query("SELECT last_seq FROM matches WHERE id = 'demo'");
  const before = rows[0].last_seq;
  await pool.query(`
    WITH new_balls AS (
      INSERT INTO balls (match_id, seq, run_id, innings, "over", delivery, outcome)
      SELECT 'demo', seq, 1, 1, 1, '{}', jsonb_build_object('innings', 1, 'runs', seq % 7)
      FROM generate_series($1::int, $2::int) AS seq)
    UPDATE matches SET last_seq = $2 WHERE id = 'demo'`, [before + 1, before + count]);
  return getBallsSince(pool, 'demo', before);
}

export async function startApp(
  pool, wsPingIntervalMs = 30_000, jwtSecret = undefined, ai = aiSettings(), commentaryBatchMs = undefined,
) {
  const events = new EventEmitter();
  const server = createServer({ wsPingIntervalMs, jwtSecret, ai, commentaryBatchMs }, pool, events);
  const port = await server.listen(0);
  const announce = (balls) => balls.forEach((ball) => events.emit('ball', ball));
  return {
    server,
    events,
    announce,
    httpUrl: `http://localhost:${port}`,
    wsUrl: `ws://localhost:${port}/ws?matchId=demo`,
    // Stores balls and announces them, as the simulator does.
    async bowl(count = 1) {
      const balls = await storeBalls(pool, count);
      announce(balls);
      return balls;
    },
  };
}

// Connects and records everything. since: a number, or undefined to leave it out.
export async function connect(app, since) {
  const socket = new WebSocket(app.wsUrl + (since === undefined ? '' : `&since=${since}`));
  const messages = [];
  const texts = [];
  socket.on('message', (data) => {
    texts.push(data.toString());
    messages.push(JSON.parse(data));
  });
  socket.on('error', () => {});
  const client = {
    socket,
    messages,
    texts,
    seqs: () => messages.filter((m) => m.type === 'ball').map((m) => m.seq),
    waitForSeq: (seq) => waitFor(() => client.seqs().at(-1) >= seq, `the client to get seq ${seq}`),
    async drop() {
      socket.terminate();
      await waitFor(() => socket.readyState === WebSocket.CLOSED, 'the client to close');
    },
  };
  await waitFor(() => messages.length > 0, 'hello');
  return client;
}

export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
