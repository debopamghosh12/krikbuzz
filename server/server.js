// Puts the Express app and the WebSocket endpoint on one HTTP server.
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { createApp } from './app.js';
import { createHub } from './hub.js';
import { attachWebSocket } from './ws.js';

// events: the emitter on which the simulator announces each stored ball.
// simulator: lets an admin ask for extra balls.
export function createServer(config, pool, events = new EventEmitter(), simulator = null) {
  const hub = createHub(pool, events);
  const httpServer = http.createServer(createApp({ pool, jwtSecret: config.jwtSecret, simulator }));
  const { wss, close: closeWebSockets } = attachWebSocket(httpServer, pool, hub, {
    pingIntervalMs: config.wsPingIntervalMs,
  });

  async function listen(port) {
    await hub.start();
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
    await closeWebSockets();
    hub.stop();
    httpServer.closeAllConnections();
    await closed;
  }

  return { listen, close, wss, hub };
}
