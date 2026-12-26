import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import express from 'express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createClientFiles } from '../server/client-files.js';

let dir;
let server;
let url;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'krikbuzz-client-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<p>page</p>');
  await writeFile(join(dir, 'assets/app-1a2b.js'), 'let a = 1;');
  await writeFile(join(dir, 'assets/app-1a2b.js.br'), brotliCompressSync('let a = 1;'));
  const app = express().use(createClientFiles(dir));
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://localhost:${server.address().port}`;
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true });
});

const get = (path, encoding) => fetch(url + path, { headers: { 'accept-encoding': encoding } });

it('sends the compressed copy to browsers that take it, and the plain one to others', async () => {
  for (const [accepts, encoding] of [['gzip, br', 'br'], ['identity', null]]) {
    const res = await get('/assets/app-1a2b.js', accepts);
    expect(res.headers.get('content-encoding')).toBe(encoding);
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('vary')).toBe('Accept-Encoding');
    expect(await res.text()).toBe('let a = 1;');
  }
});

it('the page itself is checked on every visit, and a missing asset is not cached', async () => {
  expect((await get('/', 'br')).headers.get('cache-control')).toBe('public, max-age=0');
  const missing = await get('/assets/old-9z.js', 'br');
  expect(missing.status).toBe(404);
  expect(missing.headers.get('cache-control')).toBeNull();
});
