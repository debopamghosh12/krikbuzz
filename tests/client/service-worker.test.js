// Runs the real service worker file with a pretend browser around it.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, expect, it } from 'vitest';

const ORIGIN = 'https://live.test';
let stored; // path -> Response
let online;
let version;
let handlers;
let fetched;

const isPage = (path) => path === '/' || path.startsWith('/match');
const pageHtml = () => `<script src="/assets/app-${version}.js"></script><meta content="/assets/match-${version}.js">`;
const pathOf = (key) => new URL(key.url ?? key, ORIGIN).pathname;
beforeEach(async () => {
  stored = new Map();
  online = true;
  version = 1;
  handlers = {};
  fetched = [];
  const cache = {
    match: async (key) => stored.get(pathOf(key))?.clone(),
    put: async (key, res) => { stored.set(pathOf(key), res); },
    add: async (key) => { stored.set(pathOf(key), await server(key)); },
    addAll: async (keys) => { for (const key of keys) await cache.add(key); },
    keys: async () => [...stored.keys()].map((path) => ({ url: ORIGIN + path })),
    delete: async (key) => stored.delete(pathOf(key)),
  };
  async function server(key) {
    if (!online) throw new TypeError('Failed to fetch');
    const path = pathOf(key);
    fetched.push(path);
    if (version === 'broken') return new Response('Bad gateway', { status: 502 });
    return new Response(isPage(path) ? pageHtml() : `${path} v${version}`);
  }
  const self = {
    addEventListener: (type, handler) => { handlers[type] = handler; },
    location: { origin: ORIGIN }, skipWaiting: async () => {}, clients: { claim: async () => {} },
  };
  vm.runInNewContext(readFileSync('client/public/sw.js', 'utf8'), {
    self, URL, Response, Date, fetch: server, caches: { open: async () => cache, match: cache.match },
  });
  await fire('install');
});

async function fire(type, fields = {}) {
  const waiting = [];
  let answer;
  handlers[type]({ ...fields, waitUntil: (p) => waiting.push(p), respondWith: (p) => { answer = p; } });
  const res = answer && await answer;
  await Promise.all(waiting);
  return res;
}
// Returns the text, or 'untouched' if the browser handles the request itself.
async function get(path, { method = 'GET', headers = {}, mode = 'cors' } = {}) {
  const request = { url: ORIGIN + path, method, headers: new Headers(headers), mode };
  const res = await fire('fetch', { request });
  return res ? res.text() : 'untouched';
}

it.each([
  ['/api/auth/me'], ['/api/matches/demo/chat'], ['/api/matches/demo/predictions/me'],
  ['/api/matches/demo/leaderboard'], ['/api/matches/demo/leaderboard?run=current'],
  ['/api/matches/demo/balls?since=3'], ['/api/matches/demo/history/7'], ['/api/health'],
  ['/api/matches/demo', { headers: { authorization: 'Bearer x' } }],
  ['/api/auth/login', { method: 'POST' }], ['/api/matches/demo/ask', { method: 'POST' }],
])('%s is never touched or saved', async (path, options) => {
  const before = [...stored.keys()];
  expect(await get(path, options)).toBe('untouched');
  expect([...stored.keys()]).toEqual(before);
});

it('with a connection, the page and the match always come from the server', async () => {
  version = 2; // a new deploy
  expect(await get('/')).toContain('app-2.js');
  expect(await get('/api/matches/demo')).toBe('/api/matches/demo v2');
  // The old asset is gone, and the new page works offline with its own asset.
  online = false;
  expect(await get('/')).toContain('app-2.js');
  expect(await get('/assets/app-2.js')).toBe('/assets/app-2.js v2');
  expect([...stored.keys()].filter((path) => path.startsWith('/assets/'))).toEqual(['/assets/app-2.js', '/assets/match-2.js']);
});

it('offline, the saved match says when it was saved', async () => {
  online = false;
  const request = { url: `${ORIGIN}/api/matches/demo`, method: 'GET', headers: new Headers() };
  const res = await fire('fetch', { request });
  expect(Math.abs(Date.parse(res.headers.get('x-saved-at')) - Date.now())).toBeLessThan(5_000);
  await expect(get('/api/matches/unknown')).rejects.toThrow('Failed to fetch');
});

it('while the server restarts, the saved copies are used and kept', async () => {
  version = 'broken';
  expect(await get('/')).toContain('app-1.js');
  expect(await get('/api/matches/demo')).toBe('/api/matches/demo v1');
});

it('offline, the finished matches come from the saved list', async () => {
  version = 2;
  expect(await get('/api/matches/demo/history')).toBe('/api/matches/demo/history v2');
  online = false;
  expect(await get('/api/matches/demo/history')).toBe('/api/matches/demo/history v2');
});

it('offline, home has its data, and every address opens the saved page with all its scripts', async () => {
  version = 2;
  expect(await get('/match/demo', { mode: 'navigate' })).toContain('app-2.js');
  expect(await get('/api/home')).toBe('/api/home v2');
  online = false;
  for (const path of ['/', '/match/demo', '/match/demo/history/7', '/nope']) {
    expect(await get(path, { mode: 'navigate' }), path).toContain('app-2.js');
  }
  expect(await get('/assets/match-2.js')).toBe('/assets/match-2.js v2');
  expect(await get('/api/home')).toBe('/api/home v2');
});
