// Serves the built client.
//
// Vite puts a hash of the content in the name of every file in /assets, so
// browsers may keep those for ever. index.html is checked on every visit, so a
// new deploy is seen at once. The build also writes a compressed .br copy of
// the assets: sending that costs this small server no CPU.
import { existsSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import express from 'express';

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
  return router;
}
