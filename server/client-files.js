// Serves the built client.
//
// Vite puts a hash of the content in the name of every file in /assets, so
// browsers may keep those for ever. index.html is checked on every visit, so a
// new deploy is seen at once. The build also writes a compressed .br copy of
// the assets: sending that costs this small server no CPU.
import { existsSync, readdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import express from 'express';

// The same as in client/src/pages.js. For any other path the page itself says
// that it was not found, and the status must say so too.
const PAGES = /^\/match\/demo(\/history\/\d+)?\/?$/;

export function createClientFiles(dir) {
  const router = express.Router();
  const assetsDir = join(dir, 'assets');
  const assets = new Set(existsSync(assetsDir) ? readdirSync(assetsDir) : []);

  router.get('/assets/:name', (req, res, next) => {
    const { name } = req.params;
    if (!assets.has(name)) return next();
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.vary('Accept-Encoding');
    if (assets.has(`${name}.br`) && req.acceptsEncodings('br')) {
      res.type(extname(name));
      res.set('Content-Encoding', 'br');
      req.url += '.br'; // the file express.static sends below
    }
    next();
  });
  router.use(express.static(dir));

  // The pages are drawn in the browser, so every one of them is index.html.
  router.get(/.*/, (req, res, next) => {
    if (!req.headers.accept?.includes('text/html')) return next(); // not a visitor
    res.status(PAGES.test(req.path) ? 200 : 404).set('Cache-Control', 'public, max-age=0');
    res.sendFile(resolve(dir, 'index.html'));
  });
  return router;
}
