// The WebSocket endpoint: /ws?matchId=<id>&since=<seq>
import { WebSocketServer } from 'ws';
import { findMatch } from './db/store.js';
import { parseSince } from './validate.js';

const CLOSE_BAD_REQUEST = 4400;
const CLOSE_UNKNOWN_MATCH = 4404;
const CLOSE_SERVER_ERROR = 1011; // the standard code for an unexpected error

export function attachWebSocket(httpServer, pool, { pingIntervalMs }) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  wss.on('connection', async (socket, req) => {
    // Without a listener, a socket error would crash the process.
    socket.on('error', (err) => console.error('WebSocket error:', err.message));

    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    const problem = await checkRequest(pool, req.url);
    if (problem) {
      send(socket, { type: 'error', error: problem.error });
      socket.close(problem.code, problem.error);
      return;
    }

    send(socket, { type: 'hello' });
  });

  // A dead connection (phone lost signal) never sends a close frame. So we ping
  // everyone, and drop anyone who has not answered by the next round.
  const timer = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, pingIntervalMs);
  wss.on('close', () => clearInterval(timer));

  return wss;
}

// Returns null when the request is valid, otherwise the close code and message.
async function checkRequest(pool, url) {
  const params = new URL(url, 'http://localhost').searchParams;
  const matchId = params.get('matchId');
  const since = params.get('since');

  if (!matchId) {
    return { code: CLOSE_BAD_REQUEST, error: 'matchId is required' };
  }
  if (since !== null && parseSince(since) === null) {
    return { code: CLOSE_BAD_REQUEST, error: 'since must be an integer of 0 or more' };
  }
  try {
    const match = await findMatch(pool, matchId);
    return match ? null : { code: CLOSE_UNKNOWN_MATCH, error: 'Unknown match' };
  } catch (err) {
    console.error('WebSocket match lookup failed:', err.message);
    return { code: CLOSE_SERVER_ERROR, error: 'Internal server error' };
  }
}

function send(socket, message) {
  socket.send(JSON.stringify(message));
}
