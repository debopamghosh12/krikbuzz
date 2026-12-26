// Checks the promise of the live feed: every ball reaches every client, once,
// in order and within 1 second, and a reconnecting client misses nothing.
//
//   npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 120 --churn 10 --runs 1
//
// --signups 20 also makes 20 new users sign up at the same moment, half-way.
// --predict logs every client in and predicts each next over, all within 2.5 s
// of an over's first ball, and reads the points after it, as the page does.
// --chat logs every client in and sends a chat message from each every 10 s.
// --ask logs every client in and asks a question from each every 10 s.
// --every 30 changes those 10 seconds.
// Users made by these options stay in the database: loadtest-...@example.com.
//
// Every client is connected before the measured period starts, and connected
// again before it ends. So deliveries must equal balls x clients exactly.
// The time to open runs from the first attempt until hello, retries included.
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const MATCH_ID = 'demo';
const LATE_MS = 1_000;
const CONNECT_LIMIT_MS = 60_000;
const CATCH_UP_LIMIT_MS = 30_000;

const { values: options } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000' },
    clients: { type: 'string', default: '50' },
    seconds: { type: 'string', default: '120' },
    churn: { type: 'string', default: '0' },
    runs: { type: 'string', default: '1' },
    signups: { type: 'string', default: '0' },
    predict: { type: 'boolean', default: false },
    chat: { type: 'boolean', default: false },
    ask: { type: 'boolean', default: false },
    every: { type: 'string', default: '10' },
  },
});
const baseUrl = options.url.replace(/\/+$/, '');
const clientCount = Number(options.clients);
const seconds = Number(options.seconds);
const churnCount = Math.min(Number(options.churn), clientCount);
const runCount = Number(options.runs);
const signupCount = Number(options.signups);
const everyMs = Number(options.every) * 1_000;
if (!(clientCount > 0 && seconds > 0 && churnCount >= 0 && runCount > 0)) {
  console.error('--clients, --seconds and --runs must be above 0, and --churn 0 or more');
  process.exit(1);
}

// ---- Clients ----

// run: { active, clock }. clock.offset is the server's clock minus ours, from
// the ping with the shortest round trip.
function createClient(run) {
  return {
    run,
    balls: [], // { seq, text, createdAt, arrivedAt, live }
    lastSeq: null, // the last ball we have, or the newest ball when we joined
    socket: null,
    retryTimer: null, // waiting to connect again after a failed or lost connection
    connected: false, // hello has arrived and the socket is still open
    plannedDrops: 0,
    lostConnections: 0, // closed without us asking
    failedConnects: 0,
    openedAfter: null, // ms from the first attempt until hello, retries included
    token: null, // only with --predict, --chat or --ask
  };
}

// Opens a connection. If it fails or is lost, tries again after a second.
function open(client) {
  const { run } = client;
  const url = new URL(`${baseUrl.replace(/^http/, 'ws')}/ws`);
  url.searchParams.set('matchId', MATCH_ID);
  if (client.lastSeq !== null) url.searchParams.set('since', client.lastSeq);

  let stage;
  const socket = new WebSocket(url, {
    handshakeTimeout: 15_000,
    finishRequest(request) {
      watchStages(request, url, (reached) => { stage = reached; });
      request.end();
    },
  });
  client.socket = socket;
  const startedAt = Date.now();
  let liveAfter = null;

  socket.on('open', () => { stage = 'waiting for hello'; });
  socket.on('message', (data) => {
    const arrivedAt = Date.now();
    const text = data.toString();
    const message = JSON.parse(text);
    if (message.type === 'hello') {
      // Balls up to last_seq were bowled before we joined: those are replay.
      liveAfter = message.last_seq;
      client.lastSeq ??= message.last_seq;
      client.connected = true;
      client.openedAfter ??= arrivedAt - run.startedAt;
    } else if (message.type === 'ball') {
      client.lastSeq = message.seq;
      client.balls.push({
        seq: message.seq,
        text,
        createdAt: Date.parse(message.created_at),
        arrivedAt,
        live: message.seq > liveAfter,
      });
      if (options.predict && message.seq > liveAfter && message.delivery === 1) predictNext(client, message);
    } else if (message.type === 'over_result') {
      run.overResults += 1;
      if (options.predict) readPoints(client);
    } else if (message.type === 'commentary') {
      run.commentary[message.source] += 1;
    } else if (message.type === 'chat') {
      run.chatDeliveries += 1;
    } else if (message.type === 'pong') {
      const roundTrip = arrivedAt - message.t;
      if (roundTrip < run.clock.roundTrip) {
        run.clock.roundTrip = roundTrip;
        run.clock.offset = message.server_time - (message.t + arrivedAt) / 2;
      }
    }
  });
  let error = null;
  socket.on('error', (err) => { error = err; }); // 'close' always follows
  socket.on('close', (code) => {
    if (client.socket !== socket) return; // we dropped it on purpose
    client.connected = false;
    if (!run.active) return;
    const failed = liveAfter === null;
    if (failed) client.failedConnects += 1;
    else client.lostConnections += 1;
    console.log(`${time(Date.now())} ${failed ? 'Failed connect' : 'Lost connection'}: ${reasonOf(error, code)}, `
      + `${ms(Date.now() - startedAt)} after opening it${failed ? `, last stage: ${stage}` : ''}`);
    client.retryTimer = setTimeout(open, 1_000, client);
  });
}

// Reports the stage a new connection is in, so that a failure shows where it
// got stuck: DNS, TCP, TLS (https only) or waiting for the WebSocket reply.
function watchStages(request, url, report) {
  const isAddress = isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0; // no DNS needed
  report(isAddress ? 'TCP' : 'DNS');
  request.on('socket', (socket) => {
    socket.on('lookup', (err) => { if (!err) report('TCP'); });
    socket.on('connect', () => report(url.protocol === 'wss:' ? 'TLS' : 'waiting for the WebSocket reply'));
    socket.on('secureConnect', () => report('waiting for the WebSocket reply'));
  });
}

// ws puts the HTTP status of a refused connection only in the message:
// "Unexpected server response: 503".
function reasonOf(error, closeCode) {
  if (!error) return `closed with code ${closeCode}`;
  const status = error.message.match(/server response: (\d+)/)?.[1];
  return status ? `HTTP ${status}` : error.code ?? error.message;
}

// Also cancels a waiting retry. Otherwise the client would connect during its
// planned absence and again after it, and every ball would arrive twice.
function drop(client) {
  clearTimeout(client.retryTimer);
  const { socket } = client;
  client.socket = null;
  client.connected = false;
  socket?.terminate(); // abrupt, without a goodbye
}

// Drops the connection once, at a random time, and comes back 3 to 15 s later.
async function churn(client) {
  await pause(Math.random() * Math.max(1, seconds - 20) * 1_000);
  drop(client);
  client.plannedDrops += 1;
  await pause(3_000 + Math.random() * 12_000);
  open(client);
}

async function signUpUsers() {
  if (signupCount === 0) return;
  await pause((seconds / 2) * 1_000);
  const start = Date.now();
  const requests = [];
  await Promise.all(Array.from({ length: signupCount }, () => signUp(requests)));
  console.log(`Signups at ${time(start)}: ${describe(requests)}`);
}

function signUp(requests) {
  return timedFetch(requests, '/api/auth/signup', {
    body: { email: `loadtest-${randomUUID()}@example.com`, password: randomUUID(), name: 'Load test' },
  });
}

async function predictNext(client, { innings, over }) {
  let next = { innings, over: over + 1 };
  if (over === 20) next = { innings: innings + 1, over: 1 };
  if (next.innings === 3) return;
  await pause(Math.random() * 2_500);
  if (!client.run.active) return;
  const bucket = ['0-5', '6-10', '11+'][Math.floor(Math.random() * 3)];
  await timedFetch(client.run.predictions, `/api/matches/${MATCH_ID}/predictions`, {
    token: client.token, body: { ...next, bucket },
  });
}

async function readPoints(client) {
  await pause(Math.random() * 1_000);
  if (!client.run.active) return;
  await timedFetch(client.run.reads, `/api/matches/${MATCH_ID}/predictions/me`, { token: client.token });
}

async function chat(client) {
  await pause(Math.random() * everyMs);
  while (client.run.active) {
    // A different text each time, so that no moderation decision is reused.
    timedFetch(client.run.messages, `/api/matches/${MATCH_ID}/chat`, {
      token: client.token, body: { text: `What a match! ${randomUUID().slice(0, 8)}` },
    });
    await pause(everyMs);
  }
}

const QUESTIONS = ['What is the score', 'Who is the top scorer', 'What happened in the last over',
  'How many extras', 'What is the run rate', 'Who will win'];

async function ask(client) {
  await pause(Math.random() * everyMs);
  while (client.run.active) {
    // A different text each time, so that no understood question is reused.
    const question = `${QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)]}? ${randomUUID().slice(0, 8)}`;
    timedFetch(client.run.questions, `/api/matches/${MATCH_ID}/ask`, { token: client.token, body: { question } });
    await pause(everyMs);
  }
}

// Adds { status, took } to `requests` and returns the JSON answer.
async function timedFetch(requests, path, { token, body }) {
  const start = Date.now();
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    const res = await fetch(baseUrl + path, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
    });
    const answer = await res.json();
    requests.push({ status: res.status, took: Date.now() - start });
    return answer;
  } catch {
    requests.push({ status: 'failed', took: Date.now() - start });
    return {};
  }
}

async function measureClock(client) {
  while (client.run.active) {
    if (client.connected) client.socket.send(JSON.stringify({ type: 'ping', t: Date.now() }));
    await pause(1_000);
  }
}

// ---- One run ----

async function runTest() {
  const run = {
    active: true,
    startedAt: null, // when the clients started connecting
    clock: { offset: 0, roundTrip: Infinity },
    predictions: [], // requests: { status, took }
    reads: [],
    overResults: 0,
    messages: [],
    chatDeliveries: 0,
    questions: [],
    commentary: { ai: 0, template: 0 }, // lines received, by source
  };
  const clients = Array.from({ length: clientCount }, () => createClient(run));
  try {
    if (options.predict || options.chat || options.ask) await logEveryoneIn(clients);
    run.startedAt = Date.now();
    clients.forEach(open);
    await waitUntil(() => clients.every((c) => c.connected), CONNECT_LIMIT_MS);
    const openTimes = clients.map((c) => c.openedAfter).filter((t) => t !== null).sort((a, b) => a - b);
    console.log(`Connected ${clients.filter((c) => c.connected).length} of ${clientCount}. Time to open, retries included: `
      + `p50 ${ms(percentile(openTimes, 0.5))}, p95 ${ms(percentile(openTimes, 0.95))}, slowest ${ms(openTimes.at(-1))}`);

    // Everyone is here. Count from the next ball on, the same for all clients.
    const startSeq = await getLastSeq();
    measureClock(clients.at(-1)); // the churning clients are the first ones
    const churning = clients.slice(0, churnCount).map(churn);
    if (options.chat) clients.forEach(chat);
    if (options.ask) clients.forEach(ask);
    const signups = signUpUsers();
    await pause(seconds * 1_000);
    await Promise.all([...churning, signups]);

    // Stop at the newest ball, once every client is back and has caught up.
    const endSeq = await getLastSeq();
    const caughtUp = (c) => c.connected && c.lastSeq >= endSeq;
    await waitUntil(() => clients.every(caughtUp), CATCH_UP_LIMIT_MS);
    const { balls } = await getJson(`/api/matches/${MATCH_ID}/balls?since=${startSeq}`);
    if (options.predict) {
      console.log(`Predictions: ${describe(run.predictions)}`);
      console.log(`Reading own predictions: ${describe(run.reads)}`);
      console.log(`Over results received: ${run.overResults}`);
    }
    if (options.chat) {
      console.log(`Chat messages: ${describe(run.messages)}`);
      console.log(`Chat deliveries: ${run.chatDeliveries}`);
    }
    if (options.ask) console.log(`Questions: ${describe(run.questions)}`);
    console.log(`Commentary lines received: ${run.commentary.template} template, ${run.commentary.ai} AI`);
    return compare(clients, balls.filter((ball) => ball.seq <= endSeq), run.clock);
  } finally {
    run.active = false;
    clients.forEach(drop);
  }
}

// A few at a time, because the server hashes one password at a time.
async function logEveryoneIn(clients) {
  const requests = [];
  const waiting = [...clients];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let client = waiting.shift(); client; client = waiting.shift()) {
      client.token = (await signUp(requests)).token;
    }
  }));
  console.log(`Signups: ${describe(requests)}`);
}

// Compares what each client received with what the API has stored.
function compare(clients, storedBalls, clock) {
  const stored = new Map(storedBalls.map((ball) => [ball.seq, JSON.stringify(ball)]));
  const result = {
    balls: stored.size,
    firstSeq: storedBalls[0]?.seq,
    lastSeq: storedBalls.at(-1)?.seq,
    expected: stored.size * clients.length,
    received: 0,
    live: 0,
    replayed: 0,
    missing: 0,
    duplicates: 0,
    outOfOrder: 0,
    different: 0,
    plannedDrops: 0,
    lostConnections: 0,
    failedConnects: 0,
    clock,
  };
  const latencies = [];
  const copies = new Map(); // seq -> { arrivals, createdAt, slowest } of the live copies

  for (const client of clients) {
    const seen = new Set();
    let highest = 0;
    for (const ball of client.balls) {
      if (!stored.has(ball.seq)) continue; // outside the measured period
      result.received += 1;
      if (seen.has(ball.seq)) result.duplicates += 1;
      else if (ball.seq < highest) result.outOfOrder += 1;
      if (ball.text !== stored.get(ball.seq)) result.different += 1;
      seen.add(ball.seq);
      highest = Math.max(highest, ball.seq);

      if (!ball.live) {
        result.replayed += 1; // late by design, so not part of the latency
        continue;
      }
      result.live += 1;
      const latency = ball.arrivedAt + clock.offset - ball.createdAt;
      latencies.push(latency);
      const copy = copies.get(ball.seq) ?? { arrivals: [], createdAt: ball.createdAt, slowest: 0 };
      copy.arrivals.push(ball.arrivedAt);
      copy.slowest = Math.max(copy.slowest, latency);
      copies.set(ball.seq, copy);
    }
    result.missing += stored.size - seen.size;
    result.plannedDrops += client.plannedDrops;
    result.lostConnections += client.lostConnections;
    result.failedConnects += client.failedConnects;
  }

  result.latencies = latencies.sort((a, b) => a - b);
  result.late = latencies.filter((latency) => latency > LATE_MS).length;
  result.spreads = [...copies.values()]
    .map(({ arrivals }) => Math.max(...arrivals) - Math.min(...arrivals))
    .sort((a, b) => a - b);
  result.slowestBalls = [...copies].sort((a, b) => b[1].slowest - a[1].slowest).slice(0, 3);
  result.passed = result.expected > 0 && result.received === result.expected
    && result.live > 0 && result.late === 0
    && result.missing + result.duplicates + result.outOfOrder + result.different === 0
    && result.lostConnections + result.failedConnects === 0;
  return result;
}

// ---- Helpers and output ----

async function waitUntil(condition, limitMs) {
  const giveUpAt = Date.now() + limitMs;
  while (!condition() && Date.now() < giveUpAt) await pause(50);
}

async function getJson(path) {
  const res = await fetch(baseUrl + path);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json();
}

async function getLastSeq() {
  return (await getJson(`/api/matches/${MATCH_ID}`)).last_seq;
}

function percentile(sorted, p) {
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}
const ms = (value) => (value === undefined ? '-' : `${Math.round(value)} ms`);
const time = (value) => new Date(value).toISOString().slice(11, 19);
function describe(requests) {
  const statuses = {};
  for (const { status } of requests) statuses[status] = (statuses[status] ?? 0) + 1;
  const times = requests.map((r) => r.took).sort((a, b) => a - b);
  return `${requests.length} requests, statuses ${JSON.stringify(statuses)}, `
    + `p50 ${ms(percentile(times, 0.5))}, max ${ms(times.at(-1))}`;
}
const verdict = (result) => (result.passed ? 'PASS' : 'FAIL');

function printResult(r) {
  const share = r.live ? ((100 * (r.live - r.late)) / r.live).toFixed(2) : '0';
  const slowest = r.slowestBalls
    .map(([seq, ball]) => `seq ${seq} ${ms(ball.slowest)} (${time(ball.createdAt)})`).join(', ');
  console.log(`
Balls sent             ${r.balls} (seq ${r.firstSeq} to ${r.lastSeq})
Deliveries expected    ${r.expected} (${r.balls} balls x ${clientCount} clients)
Deliveries received    ${r.received} (${r.live} live, ${r.replayed} replayed)
Missing                ${r.missing}
Duplicates             ${r.duplicates}
Out of order           ${r.outOfOrder}
Different from /balls  ${r.different}
Planned drops          ${r.plannedDrops}
Lost connections       ${r.lostConnections}
Failed connects        ${r.failedConnects}
Clock difference       ${ms(r.clock.offset)} (shortest round trip ${ms(r.clock.roundTrip)})
Live latency           p50 ${ms(percentile(r.latencies, 0.5))}, p95 ${ms(percentile(r.latencies, 0.95))}, p99 ${ms(percentile(r.latencies, 0.99))}, max ${ms(r.latencies.at(-1))}
Live within 1 second   ${share}% (${r.late} late)
Slowest balls          ${slowest}
First to last client   median ${ms(percentile(r.spreads, 0.5))}, max ${ms(r.spreads.at(-1))}

${verdict(r)}`);
}

async function main() {
  console.log(`${clientCount} clients, ${churnCount} dropping, ${seconds} s, ${baseUrl}`);
  const results = [];
  for (let n = 1; n <= runCount; n += 1) {
    if (runCount > 1) console.log(`\n--- Run ${n} of ${runCount} ---`);
    const result = await runTest();
    printResult(result);
    results.push(result);
  }

  if (runCount > 1) {
    console.log('\n--- Summary ---');
    results.forEach((r, i) => console.log(
      `Run ${i + 1}: ${verdict(r)}, ${r.received}/${r.expected} deliveries, `
      + `p50 ${ms(percentile(r.latencies, 0.5))}, p99 ${ms(percentile(r.latencies, 0.99))}, `
      + `max ${ms(r.latencies.at(-1))}, ${r.late} late`));
    const worst = Math.max(...results.map((r) => r.latencies.at(-1) ?? 0));
    console.log(`Worst latency overall: ${ms(worst)}`);
  }
  process.exit(results.every((r) => r.passed) ? 0 : 1);
}

main().catch((err) => {
  console.error('Load test could not finish:', err.message);
  console.log('FAIL');
  process.exit(1);
});
