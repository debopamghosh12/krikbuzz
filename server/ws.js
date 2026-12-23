// The WebSocket endpoint: /ws?matchId=<id>&since=<seq>
import { WebSocketServer } from 'ws';
import { parseSince } from './validate.js';

const CLOSE_BAD_REQUEST = 4400;
const CLOSE_UNKNOWN_MATCH = 4404;

// Until matches live in the database (Checkpoint 3), demo is the only one.
const KNOWN_MATCH_IDS = new Set(['demo']);

export function attachWebSocket(httpServer, { pingIntervalMs }) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  wss.on('connection', (socket, req) => {
    // Without a listener, a socket error would crash the process.
    socket.on('error', (err) => console.error('WebSocket error:', err.message));

    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    const problem = checkRequest(req.url);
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
function checkRequest(url) {
  const params = new URL(url, 'http://localhost').searchParams;
  const matchId = params.get('matchId');
  const since = params.get('since');

  if (!matchId) {
    return { code: CLOSE_BAD_REQUEST, error: 'matchId is required' };
  }
  if (since !== null && parseSince(since) === null) {
    return { code: CLOSE_BAD_REQUEST, error: 'since must be an integer of 0 or more' };
  }
  if (!KNOWN_MATCH_IDS.has(matchId)) {
    return { code: CLOSE_UNKNOWN_MATCH, error: 'Unknown match' };
  }
  return null;
}

function send(socket, message) {
  socket.send(JSON.stringify(message));
}
