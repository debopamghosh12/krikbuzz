// Puts the Express app and the WebSocket endpoint on one HTTP server.
import http from 'node:http';
import { createApp } from './app.js';
import { attachWebSocket } from './ws.js';

export function createServer(config, pool) {
  const httpServer = http.createServer(createApp(pool));
  const wss = attachWebSocket(httpServer, pool, { pingIntervalMs: config.wsPingIntervalMs });

  function listen(port) {
    return new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, () => {
        httpServer.off('error', reject);
        resolve(httpServer.address().port);
      });
    });
  }

  async function close() {
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    const closed = new Promise((resolve) => httpServer.close(resolve));
    httpServer.closeAllConnections();
    await closed;
  }

  return { listen, close, wss };
}
