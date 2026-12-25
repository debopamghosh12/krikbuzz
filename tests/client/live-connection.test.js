// The connection module with fake timers and a fake browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveConnection } from '../../client/src/liveConnection.js';

let browser;
let sockets;
let balls;
let statuses;
let errors;
let others;
let connection;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(1); // always the longest delay
  sockets = [];
  balls = [];
  statuses = [];
  errors = [];
  others = [];

  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.closed = false;
      sockets.push(this);
    }

    close() {
      this.closed = true; // like a dead network: no close event follows
    }
  }
  browser = new EventTarget();
  browser.WebSocket = FakeSocket;
  browser.location = { protocol: 'https:', host: 'krikbuzz.example' };
  browser.navigator = { onLine: true };
  browser.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });

  connection = createLiveConnection({
    matchId: 'demo',
    lastSeq: 10,
    onBall: (ball) => balls.push(ball.seq),
    onStatus: (status) => statuses.push(status),
    onError: (text) => errors.push(text),
    onMessage: (message) => others.push(message),
    browser,
  });
  connection.start();
});
afterEach(() => {
  connection.stop();
  expect(vi.getTimerCount()).toBe(0); // stop() leaves no timer behind
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const socket = () => sockets.at(-1);
const since = () => Number(new URL(socket().url).searchParams.get('since'));
const send = (message, to = socket()) => to.onmessage?.({ data: JSON.stringify(message) });
const sendBalls = (...seqs) => seqs.forEach((seq) => send({ type: 'ball', seq }));
const wait = (ms) => vi.advanceTimersByTime(ms);

it('passes on other messages, which say nothing about balls', () => {
  send({ type: 'hello', last_seq: 10, oldest_seq: 1 });
  send({ type: 'over_result', over: 4 });
  expect(others).toEqual([{ type: 'over_result', over: 4 }]);
  expect(balls).toEqual([]);
  expect(statuses).toEqual([]);
});

it('connects over wss with the last seq, and is live once a ball arrives', () => {
  expect(socket().url).toBe('wss://krikbuzz.example/ws?matchId=demo&since=10');
  send({ type: 'hello', last_seq: 10, oldest_seq: 1 });
  expect(statuses).toEqual([]);
  sendBalls(11, 12);
  expect(statuses).toEqual(['live']);
  expect(balls).toEqual([11, 12]);
});

describe('the 8-second rule', () => {
  it('reconnects with the last good seq, without waiting for a close event', () => {
    sendBalls(11);
    const old = socket();
    wait(7_999);
    expect(old.closed).toBe(false);
    wait(1);
    expect(old.closed).toBe(true);
    expect(statuses).toEqual(['live', 'reconnecting']);
    wait(1_000);
    expect(sockets).toHaveLength(2);
    expect(since()).toBe(11);
  });

  it('starts again with every ball', () => {
    for (let seq = 11; seq <= 20; seq += 1) {
      wait(7_000);
      sendBalls(seq);
    }
    expect(sockets).toHaveLength(1);
  });

  it('also covers a connection that never opens', () => {
    wait(8_000 + 1_000);
    expect(sockets).toHaveLength(2);
  });

  it('ignores whatever the old socket still does', () => {
    const old = socket();
    wait(9_000);
    expect(sockets).toHaveLength(2);
    expect(old.onclose).toBeNull();
    send({ type: 'ball', seq: 11 }, old);
    expect(balls).toEqual([]);
  });
});

describe('retry delays', () => {
  // The delays before the next attempts, when each one fails at once.
  function delays(count) {
    return Array.from({ length: count }, () => {
      const before = sockets.length;
      socket().onclose();
      const start = Date.now();
      while (sockets.length === before) wait(100);
      return Date.now() - start;
    });
  }

  it('grow from 1 second to at most 10', () => {
    expect(delays(6)).toEqual([1_000, 2_000, 4_000, 8_000, 10_000, 10_000]);
  });

  it('are random', () => {
    Math.random.mockReturnValue(0.25);
    expect(delays(1)).toEqual([300]); // 250 ms, seen in steps of 100
  });

  it('start again after a ball arrives, but not after hello alone', () => {
    delays(3);
    send({ type: 'hello', last_seq: 10, oldest_seq: 1 });
    expect(delays(1)).toEqual([8_000]);
    sendBalls(11);
    expect(delays(1)).toEqual([1_000]);
  });
});

describe('seq', () => {
  it('a ball seen before is ignored', () => {
    sendBalls(11, 11, 10, 12);
    expect(balls).toEqual([11, 12]);
    expect(sockets).toHaveLength(1);
  });

  it('a skipped seq reconnects with the last good one, and shows nothing out of order', () => {
    sendBalls(11, 13);
    expect(balls).toEqual([11]);
    wait(1_000);
    expect(since()).toBe(11);
    sendBalls(12, 13, 14);
    expect(balls).toEqual([11, 12, 13, 14]);
  });

  it('balls the server has deleted do not count as skipped', () => {
    send({ type: 'hello', last_seq: 900, oldest_seq: 500 });
    sendBalls(500, 501);
    expect(balls).toEqual([500, 501]);
    expect(sockets).toHaveLength(1);
  });
});

describe('offline, online and visible', () => {
  it('going offline shows it, and coming back connects at once', () => {
    sendBalls(11);
    browser.navigator.onLine = false;
    browser.dispatchEvent(new Event('offline'));
    expect(statuses.at(-1)).toBe('offline');
    wait(20_000);

    const before = sockets.length;
    browser.navigator.onLine = true;
    browser.dispatchEvent(new Event('online'));
    expect(sockets).toHaveLength(before + 1); // no waiting
    expect(since()).toBe(11);
    sendBalls(12, 13);
    expect(statuses.at(-1)).toBe('live');
    expect(balls).toEqual([11, 12, 13]);
  });

  it('a tab that becomes visible reconnects if stale', () => {
    sendBalls(11);
    // A sleeping phone: the clock moves on but no timer runs.
    vi.setSystemTime(Date.now() + 60_000);
    browser.document.dispatchEvent(new Event('visibilitychange'));
    expect(sockets).toHaveLength(2);
    expect(since()).toBe(11);
  });

  it('and does nothing if balls are arriving, or if it was hidden', () => {
    sendBalls(11);
    wait(3_000);
    browser.document.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('online'));
    browser.document.visibilityState = 'hidden';
    vi.setSystemTime(Date.now() + 60_000);
    browser.document.dispatchEvent(new Event('visibilitychange'));
    expect(sockets).toHaveLength(1);
  });
});

it('an error message is shown and nothing is retried', () => {
  const refused = socket();
  send({ type: 'error', error: 'Unknown match' });
  expect(errors).toEqual(['Unknown match']);
  expect(statuses).toEqual(['error']);
  expect(refused.closed).toBe(true);
  wait(60_000);
  browser.dispatchEvent(new Event('online'));
  browser.document.dispatchEvent(new Event('visibilitychange'));
  expect(sockets).toHaveLength(1);
});
