// Puts the Express app and the WebSocket endpoint on one HTTP server.
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { createAi } from './ai/client.js';
import { createApp } from './app.js';
import { createBallFirst } from './ball-first.js';
import { createCommentator } from './commentary/commentator.js';
import { createHub } from './hub.js';
import { createScorer } from './predictions/scorer.js';
import { createSummarizer } from './summary/summarizer.js';
import { attachWebSocket } from './ws.js';

// events: the emitter on which the simulator announces each stored ball and
// the end of each over, see simulator.js.
// simulator: lets an admin ask for extra balls.
export function createServer(config, pool, events = new EventEmitter(), simulator = null) {
  const hub = createHub(pool, events);
  const scorer = createScorer(pool, events, hub);
  const ai = createAi(config.ai);
  const commentator = createCommentator({
    pool, events, hub, ai, batchEveryMs: config.commentaryBatchMs,
  });
  const summarizer = createSummarizer({ pool, events, hub, ai });
  const ballFirst = createBallFirst(events);
  const app = createApp({
    pool,
    jwtSecret: config.jwtSecret,
    simulator,
    events,
    hub,
    ai,
    ballFirst,
    tickMs: config.ballIntervalMs,
    teamVariety: config.teamVariety,
  });
  const httpServer = http.createServer(app);
  const { wss, close: closeWebSockets } = attachWebSocket(httpServer, pool, hub, {
    pingIntervalMs: config.wsPingIntervalMs,
  });

  async function listen(port) {
    await hub.start();
    scorer.start();
    commentator.start();
    summarizer.start();
    await new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, () => {
        httpServer.off('error', reject);
        resolve();
      });
    });
    return httpServer.address().port;
  }

  async function close() {
    const closed = new Promise((resolve) => httpServer.close(resolve));
    await scorer.stop(); // first, so its last result still reaches the clients
    await commentator.stop();
    await summarizer.stop();
    await closeWebSockets();
    hub.stop();
    httpServer.closeAllConnections();
    await closed;
  }

  return { listen, close, wss, hub };
}
