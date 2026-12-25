// Keeps one live connection to a match, and hands over every ball once and in
// order. Plain JavaScript without React, so it can be tested with fake timers.
//
// It only needs to remember one thing: the seq of the last good ball. Every
// connection asks for the balls after it, so whatever went wrong, reconnecting
// is always the way to repair it.

export const STALE_MS = 8_000; // balls come every 2.5 s, so 8 s of silence is a fault
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 10_000;

// lastSeq: the newest ball the page already has.
// onBall(ball), onStatus('connecting' | 'live' | 'reconnecting' | 'offline' | 'error'),
// onError(text): the server refused us, and we stop.
// onOverResult(message): an over was scored. These are not replayed.
// browser: only replaced in tests.
export function createLiveConnection({
  matchId, lastSeq, onBall, onStatus, onError, onOverResult, browser = window,
}) {
  let socket = null;
  let status = 'connecting';
  let failures = 0; // attempts since the last ball
  let lastBallAt = 0;
  let staleTimer;
  let retryTimer;

  function setStatus(next) {
    if (next === status) return;
    status = next;
    onStatus(next);
  }

  function connect() {
    dropSocket();
    clearTimeout(retryTimer);
    const { protocol, host } = browser.location;
    const scheme = protocol === 'https:' ? 'wss' : 'ws'; // an https page may only use wss
    const query = `matchId=${encodeURIComponent(matchId)}&since=${lastSeq}`;
    socket = new browser.WebSocket(`${scheme}://${host}/ws?${query}`);
    socket.onmessage = (event) => receive(JSON.parse(event.data));
    socket.onclose = reconnect;
    watchForSilence(); // also covers a connection that never opens
  }

  // Forgets the old socket at once. Its close event can take 20 seconds to
  // arrive when the network is gone, and by then it must not disturb the new one.
  function dropSocket() {
    clearTimeout(staleTimer);
    if (!socket) return;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
    socket = null;
  }

  function watchForSilence() {
    clearTimeout(staleTimer);
    staleTimer = setTimeout(reconnect, STALE_MS);
  }

  function reconnect() {
    dropSocket();
    clearTimeout(retryTimer);
    setStatus(browser.navigator.onLine ? 'reconnecting' : 'offline');
    // A random delay, so that after a server restart the fans do not all come
    // back at the same moment. It grows while nothing works.
    const longest = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** failures);
    failures += 1;
    retryTimer = setTimeout(connect, Math.random() * longest);
  }

  function receive(message) {
    if (message.type === 'hello') skipDeletedBalls(message.oldest_seq);
    else if (message.type === 'ball') receiveBall(message);
    else if (message.type === 'over_result') onOverResult(message);
    else if (message.type === 'error') {
      stop();
      setStatus('error');
      onError(message.error);
    }
  }

  // After a very long absence the server no longer has the next ball. Without
  // this, its oldest ball would look like a gap and we would reconnect for ever.
  function skipDeletedBalls(oldestSeq) {
    lastSeq = Math.max(lastSeq, oldestSeq - 1);
  }

  function receiveBall(ball) {
    if (ball.seq <= lastSeq) return; // already seen
    if (ball.seq > lastSeq + 1) return reconnect(); // one is missing: ask again from lastSeq
    lastSeq = ball.seq;
    lastBallAt = Date.now();
    failures = 0;
    watchForSilence();
    setStatus('live');
    onBall(ball);
  }

  // The browser is back online or the tab is visible again. Phones pause timers
  // in the background, so do not trust ours: look at the clock.
  function checkNow() {
    const isFresh = status === 'live' && Date.now() - lastBallAt < STALE_MS;
    if (isFresh) return;
    failures = 0;
    connect();
  }

  function checkIfVisible() {
    if (browser.document.visibilityState === 'visible') checkNow();
  }

  function start() {
    browser.addEventListener('online', checkNow);
    browser.addEventListener('offline', reconnect);
    browser.document.addEventListener('visibilitychange', checkIfVisible);
    connect();
  }

  function stop() {
    browser.removeEventListener('online', checkNow);
    browser.removeEventListener('offline', reconnect);
    browser.document.removeEventListener('visibilitychange', checkIfVisible);
    dropSocket();
    clearTimeout(retryTimer);
  }

  return { start, stop };
}
