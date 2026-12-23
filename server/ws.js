// The WebSocket endpoint: /ws?matchId=<id>&since=<seq>
// Checks each request, answers pings and drops dead connections. The hub does
// everything about balls.
import { WebSocketServer } from 'ws';
import { findMatch } from './db/store.js';
import { parseSince } from './validate.js';

const CLOSE_GOING_AWAY = 1001; // the standard code for a server shutting down
const CLOSE_BAD_REQUEST = 4400;
const CLOSE_UNKNOWN_MATCH = 4404;
const CLOSE_SERVER_ERROR = 1011; // the standard code for an unexpected error

const UNKNOWN_MATCH = { code: CLOSE_UNKNOWN_MATCH, error: 'Unknown match' };

export function attachWebSocket(httpServer, pool, hub, { pingIntervalMs }) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 16 * 1024,
    perMessageDeflate: false, // compressing for every client costs too much CPU
    closeTimeout: 2_000, // after close(), wait this long, then terminate
  });

  wss.on('connection', async (socket, req) => {
    // Without a listener, a socket error would crash the process.
    socket.on('error', (err) => console.error('WebSocket error:', err.message));

    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    const { problem, match, since } = await checkRequest(pool, req.url);
    if (socket.readyState !== socket.OPEN) return; // it left while we were checking
    if (problem) return refuse(socket, problem);
    if (!hub.join(socket, match, since)) return refuse(socket, UNKNOWN_MATCH);

    socket.on('message', (data) => answerPing(socket, data));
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

  // Resolves when every client has gone, which closeTimeout limits to 2 seconds.
  async function close() {
    clearInterval(timer);
    wss.close(); // refuse new clients
    await Promise.all([...wss.clients].map((socket) => new Promise((resolve) => {
      socket.on('close', resolve);
      socket.close(CLOSE_GOING_AWAY, 'Server restarting');
    })));
  }

  return { wss, close };
}

// Returns { match, since } for a valid request, otherwise { problem }.
async function checkRequest(pool, url) {
  const params = new URL(url, 'http://localhost').searchParams;
  const matchId = params.get('matchId');
  const sinceText = params.get('since');
  const since = sinceText === null ? null : parseSince(sinceText);

  if (!matchId) {
    return { problem: { code: CLOSE_BAD_REQUEST, error: 'matchId is required' } };
  }
  if (sinceText !== null && since === null) {
    return { problem: { code: CLOSE_BAD_REQUEST, error: 'since must be an integer of 0 or more' } };
  }
  try {
    const match = await findMatch(pool, matchId);
    return match ? { match, since } : { problem: UNKNOWN_MATCH };
  } catch (err) {
    console.error('WebSocket match lookup failed:', err.message);
    return { problem: { code: CLOSE_SERVER_ERROR, error: 'Internal server error' } };
  }
}

// An error message tells the client that trying again will not help. Our own
// failures are temporary, so for those it only sees the close and reconnects.
function refuse(socket, { code, error }) {
  if (code !== CLOSE_SERVER_ERROR) socket.send(JSON.stringify({ type: 'error', error }));
  socket.close(code, error);
}

// Lets a client measure its delay and clock difference. Anything else is ignored.
function answerPing(socket, data) {
  let message;
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  if (message?.type !== 'ping' || typeof message.t !== 'number') return;
  socket.send(JSON.stringify({ type: 'pong', t: message.t, server_time: Date.now() }));
}
