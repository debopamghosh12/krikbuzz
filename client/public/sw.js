// The service worker: lets the page open without a connection and show the last
// saved scorecard.
//
// Network first: with a connection, the page and the score always come from the
// server, so a new deploy is seen at once. The saved copies are only used when
// the server cannot be reached. Only the requests below are ever saved. Login,
// chat, predictions, the leaderboard and Ask pass through untouched.

const CACHE = 'krikbuzz';
const PAGE = '/';
const FILES = ['/icon.svg', '/icon-192.png', '/manifest.webmanifest'];
// Home, the match list, one match, and its finished ones.
const DATA = /^\/api\/(home|matches(\/[^/]+(\/history)?)?)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await savePage(await fetch(PAGE, { cache: 'no-cache' }));
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES);
    // The page asked for its data before this worker was there.
    for (const path of ['/api/home', '/api/matches/demo', '/api/matches/demo/history']) {
      await saveData(path, await fetch(path));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.headers.has('authorization')) return; // an answer for one person

  // Every page is the same file, and draws what belongs to its address.
  if (url.pathname === PAGE || request.mode === 'navigate') event.respondWith(networkFirst(event, PAGE, savePage));
  else if (DATA.test(url.pathname) && url.search === '') {
    event.respondWith(networkFirst(event, url.pathname, (res) => saveData(url.pathname, res)));
  } else if (url.pathname.startsWith('/assets/')) event.respondWith(savedFirst(request));
  else if (FILES.includes(url.pathname)) event.respondWith(networkFirst(event, url.pathname));
});

async function networkFirst(event, key, save) {
  let res;
  try {
    res = await fetch(event.request);
  } catch (err) {
    const saved = await caches.match(key);
    if (saved) return saved;
    throw err;
  }
  // While the server restarts, the host answers with its own error page.
  if (res.status >= 500) return (await caches.match(key)) ?? res;
  if (res.ok && save) event.waitUntil(save(res.clone()).catch(() => {})); // the disk may be full
  return res;
}

// The name of an asset changes with its content, so a saved one is never old.
async function savedFirst(request) {
  return (await caches.match(request)) ?? fetch(request);
}

// Saves the page together with all assets of its version, also those it loads
// later: the build lists them in the page, see vite.config.js. And it removes
// those of older versions, so page and assets always fit together.
async function savePage(res) {
  const html = await res.clone().text();
  const assets = html.match(/\/assets\/[^"]+/g) ?? [];
  const cache = await caches.open(CACHE);
  for (const path of assets) if (!(await cache.match(path))) await cache.add(path);
  await cache.put(PAGE, res);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith('/assets/') && !assets.includes(pathname)) await cache.delete(url);
  }
}

// Notes the time, which the page shows as "last updated at".
async function saveData(path, res) {
  if (!res.ok) return;
  const headers = { 'content-type': 'application/json', 'x-saved-at': new Date().toISOString() };
  const cache = await caches.open(CACHE);
  await cache.put(path, new Response(await res.text(), { headers }));
}
