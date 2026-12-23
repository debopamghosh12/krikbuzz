import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createServer } from '../server/server.js';
import { createMigratedDatabase } from './helpers/db.js';

const PING_INTERVAL_MS = 50;

describe('WebSocket /ws', () => {
  let db;
  let server;
  let baseUrl;

  beforeAll(async () => {
    db = await createMigratedDatabase();
    server = createServer({ wsPingIntervalMs: PING_INTERVAL_MS }, db.pool);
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
      expect(message).toEqual({ type: 'hello' });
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
});
