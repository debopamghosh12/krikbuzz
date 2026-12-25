import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createServer } from '../server/server.js';
import { createMigratedDatabase } from './helpers/db.js';
import { waitFor } from './helpers/simulators.js';
import { aiSettings } from './helpers/fake-ai.js';

const PING_INTERVAL_MS = 50;

describe('WebSocket /ws', () => {
  let db;
  let server;
  let baseUrl;

  beforeAll(async () => {
    db = await createMigratedDatabase();
    server = createServer({ wsPingIntervalMs: PING_INTERVAL_MS, ai: aiSettings() }, db.pool);
    baseUrl = `ws://localhost:${await server.listen(0)}`;
  });
  afterAll(async () => {
    await server?.close();
    await db?.drop();
  });

  // Records everything until the server closes the connection.
  function connectUntilClosed(path) {
    return new Promise((resolve, reject) => {
      const messages = [];
      const socket = new WebSocket(baseUrl + path);
      socket.on('message', (data) => messages.push(JSON.parse(data)));
      socket.on('close', (code) => resolve({ code, messages }));
      socket.on('error', reject);
    });
  }

  function connectUntilFirstMessage(path, options) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(baseUrl + path, options);
      socket.once('message', (data) => resolve({ socket, message: JSON.parse(data) }));
      socket.on('error', reject);
    });
  }

  it.each(['/ws?matchId=demo', '/ws?matchId=demo&since=0', '/ws?matchId=demo&since=42'])(
    'sends hello first for %s',
    async (path) => {
      const { socket, message } = await connectUntilFirstMessage(path);
      expect(message).toEqual({ type: 'hello', last_seq: 0, oldest_seq: 1 });
      socket.terminate();
    },
  );

  it.each([
    ['/ws', 4400],
    ['/ws?matchId=', 4400],
    ['/ws?matchId=demo&since=abc', 4400],
    ['/ws?matchId=demo&since=-1', 4400],
    ['/ws?matchId=demo&since=1.5', 4400],
    ['/ws?matchId=demo&since=', 4400],
    ['/ws?matchId=unknown', 4404],
  ])('sends one error and closes for %s with %i', async (path, code) => {
    const result = await connectUntilClosed(path);
    expect(result.code).toBe(code);
    expect(result.messages).toEqual([{ type: 'error', error: expect.any(String) }]);
  });

  it('a failed match lookup closes with 1011 and no error message, so clients retry', async () => {
    let broken = false;
    const pool = {
      query: (...args) => (broken ? Promise.reject(new Error('database is away')) : db.pool.query(...args)),
    };
    const failing = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings() }, pool);
    const socket = new WebSocket(`ws://localhost:${await failing.listen(0)}/ws?matchId=demo`);
    broken = true;
    const messages = [];
    socket.on('message', (data) => messages.push(data));
    expect(await new Promise((resolve) => socket.on('close', resolve))).toBe(1011);
    expect(messages).toEqual([]);
    await failing.close();
  });

  it('keeps a client that answers pings', async () => {
    const { socket } = await connectUntilFirstMessage('/ws?matchId=demo');
    await new Promise((resolve) => setTimeout(resolve, PING_INTERVAL_MS * 5));
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.terminate();
  });

  it('drops a client that does not answer pings', async () => {
    const { socket } = await connectUntilFirstMessage('/ws?matchId=demo', { autoPong: false });
    const code = await new Promise((resolve) => socket.on('close', resolve));
    expect(code).toBe(1006); // 1006 = connection lost without a close frame
  });

  it('answers a ping with the same t and the server time', async () => {
    const { socket } = await connectUntilFirstMessage('/ws?matchId=demo');
    const reply = new Promise((resolve) => socket.once('message', (data) => resolve(JSON.parse(data))));
    socket.send('{"type":"ping","t":123.5}');
    const pong = await reply;
    expect(pong).toEqual({ type: 'pong', t: 123.5, server_time: expect.any(Number) });
    expect(Math.abs(pong.server_time - Date.now())).toBeLessThan(1_000);
    socket.terminate();
  });

  it('ignores every other message and keeps working', async () => {
    const { socket } = await connectUntilFirstMessage('/ws?matchId=demo');
    const replies = [];
    socket.on('message', (data) => replies.push(JSON.parse(data)));
    for (const bad of ['not json', '', 'null', '[]', '5', '{}', '{"type":"ping"}',
      '{"type":"ping","t":"1"}', '{"type":"ball","seq":1}', Buffer.from([0, 255])]) {
      socket.send(bad);
    }
    socket.send('{"type":"ping","t":7}');
    await waitFor(() => replies.length > 0, 'the pong');
    expect(replies).toEqual([{ type: 'pong', t: 7, server_time: expect.any(Number) }]);
    socket.terminate();
  });

  it('terminates a refused client that never finishes closing', async () => {
    const quiet = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings() }, db.pool); // no ping timeout to help
    const url = `ws://localhost:${await quiet.listen(0)}/ws?matchId=unknown`;
    const socket = new WebSocket(url);
    socket.on('upgrade', (res) => res.socket.pause()); // so it never sees the close frame
    await waitFor(() => quiet.wss.clients.size === 1, 'the connection');
    const start = Date.now();
    await waitFor(() => quiet.wss.clients.size === 0, 'the server to give up', 5_000);
    expect(Date.now() - start).toBeGreaterThan(1_500);
    expect(Date.now() - start).toBeLessThan(3_500);
    socket.terminate();
    await quiet.close();
  });

  it('closes clients with 1001 when the server stops', async () => {
    const stopping = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings() }, db.pool);
    const socket = new WebSocket(`ws://localhost:${await stopping.listen(0)}/ws?matchId=demo`);
    await new Promise((resolve) => socket.once('message', resolve));
    const code = new Promise((resolve) => socket.on('close', resolve));
    await stopping.close();
    expect(await code).toBe(1001);
  });
});
