// Checks the promise of the live feed: every ball reaches every client, once,
// in order and within 1 second, and a reconnecting client misses nothing.
//
//   npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 120 --churn 10
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const MATCH_ID = 'demo';
const LATE_MS = 1_000;

const { values: options } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000' },
    clients: { type: 'string', default: '50' },
    seconds: { type: 'string', default: '120' },
    churn: { type: 'string', default: '0' },
  },
});
const baseUrl = options.url.replace(/\/+$/, '');
const clientCount = Number(options.clients);
const seconds = Number(options.seconds);
const churnCount = Math.min(Number(options.churn), clientCount);
if (!(clientCount > 0 && seconds > 0 && churnCount >= 0)) {
  console.error('--clients and --seconds must be above 0, and --churn 0 or more');
  process.exit(1);
}

// server clock - our clock, from the ping with the shortest round trip.
const clock = { offset: 0, roundTrip: Infinity };
let running = true;

function createClient() {
  return {
    startSeq: null, // last_seq in the first hello: we expect every ball after it
    balls: [], // { seq, text, createdAt, arrivedAt, live }
    socket: null,
    plannedDrops: 0,
    lostConnections: 0, // closed without us asking
    failedConnects: 0,
  };
}

const lastSeqOf = (client) => client.balls.at(-1)?.seq ?? client.startSeq;

// Opens a connection. Resolves with true at hello, or false if it failed.
function open(client) {
  return new Promise((resolve) => {
    const url = new URL(`${baseUrl.replace(/^http/, 'ws')}/ws`);
    url.searchParams.set('matchId', MATCH_ID);
    if (client.startSeq !== null) url.searchParams.set('since', lastSeqOf(client));

    const socket = new WebSocket(url, { handshakeTimeout: 15_000 });
    client.socket = socket;
    let liveAfter = null;

    socket.on('message', (data) => {
      const arrivedAt = Date.now();
      const text = data.toString();
      const message = JSON.parse(text);
      if (message.type === 'hello') {
        // Balls up to last_seq were bowled before we joined: those are replay.
        liveAfter = message.last_seq;
        client.startSeq ??= message.last_seq;
        resolve(true);
      } else if (message.type === 'ball') {
        client.balls.push({
          seq: message.seq,
          text,
          createdAt: Date.parse(message.created_at),
          arrivedAt,
          live: message.seq > liveAfter,
        });
      } else if (message.type === 'pong') {
        const roundTrip = arrivedAt - message.t;
        if (roundTrip < clock.roundTrip) {
          clock.roundTrip = roundTrip;
          clock.offset = message.server_time - (message.t + arrivedAt) / 2;
        }
      }
    });
    socket.on('error', () => {}); // 'close' always follows
    socket.on('close', () => {
      if (client.socket !== socket) return; // we dropped it on purpose
      client.socket = null;
      if (liveAfter === null) client.failedConnects += 1;
      else if (running) client.lostConnections += 1;
      resolve(false);
      if (running) setTimeout(() => running && open(client), 1_000); // as a real client would
    });
  });
}

// Drops the connection once, without a goodbye, and comes back 3 to 15 s later.
async function churn(client) {
  const latestDrop = Math.max(2, seconds - 20); // leaves time to come back
  await pause(1_000 * (1 + Math.random() * (latestDrop - 1)));
  const socket = client.socket;
  client.socket = null;
  client.plannedDrops += 1;
  socket?.terminate();
  await pause(1_000 * (3 + Math.random() * 12));
  await open(client);
}

async function measureClock(client) {
  while (running) {
    if (client.socket?.readyState === WebSocket.OPEN) {
      client.socket.send(JSON.stringify({ type: 'ping', t: Date.now() }));
    }
    await pause(1_000);
  }
}

async function getJson(path) {
  const res = await fetch(baseUrl + path);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json();
}

function percentile(sorted, p) {
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}
const byNumber = (a, b) => a - b;
const ms = (value) => (value === undefined ? '-' : `${Math.round(value)} ms`);

async function main() {
  console.log(`${clientCount} clients, ${churnCount} dropping, ${seconds} s, ${baseUrl}`);
  const clients = Array.from({ length: clientCount }, createClient);
  const opened = await Promise.all(clients.map(open));
  console.log(`Connected ${opened.filter(Boolean).length} of ${clientCount}`);

  measureClock(clients.at(-1)); // the churning clients are the first ones
  const churning = clients.slice(0, churnCount).map(churn);
  await pause(seconds * 1_000);
  await Promise.all(churning);

  // Stop at the newest ball, and give it a moment to reach everyone.
  const endSeq = (await getJson(`/api/matches/${MATCH_ID}`)).last_seq;
  const giveUpAt = Date.now() + 10_000;
  while (Date.now() < giveUpAt && clients.some((c) => (lastSeqOf(c) ?? 0) < endSeq)) {
    await pause(50);
  }
  running = false;

  const joined = clients.filter((c) => c.startSeq !== null);
  const firstSeq = Math.min(...joined.map((c) => c.startSeq));
  const { balls } = await getJson(`/api/matches/${MATCH_ID}/balls?since=${firstSeq}`);
  const stored = new Map(balls.filter((b) => b.seq <= endSeq).map((b) => [b.seq, JSON.stringify(b)]));
  for (const client of clients) client.socket?.terminate();

  const total = { expected: 0, missing: 0, duplicates: 0, outOfOrder: 0, different: 0, replayed: 0 };
  const latencies = [];
  const arrivals = new Map(); // seq -> arrival times of the live copies
  const slowest = new Map(); // seq -> { latency, createdAt } of its slowest copy
  for (const client of joined) {
    const seen = new Set();
    let highest = client.startSeq;
    for (const ball of client.balls) {
      if (ball.seq > endSeq) continue;
      if (seen.has(ball.seq)) total.duplicates += 1;
      else if (ball.seq < highest) total.outOfOrder += 1;
      seen.add(ball.seq);
      highest = Math.max(highest, ball.seq);
      if (ball.text !== stored.get(ball.seq)) total.different += 1;

      if (!ball.live) {
        total.replayed += 1;
        continue;
      }
      const latency = ball.arrivedAt + clock.offset - ball.createdAt;
      latencies.push(latency);
      if (!(slowest.get(ball.seq)?.latency >= latency)) {
        slowest.set(ball.seq, { latency, createdAt: ball.createdAt });
      }
      arrivals.set(ball.seq, [...(arrivals.get(ball.seq) ?? []), ball.arrivedAt]);
    }
    for (const seq of stored.keys()) {
      if (seq <= client.startSeq) continue;
      total.expected += 1;
      if (!seen.has(seq)) total.missing += 1;
    }
  }

  latencies.sort(byNumber);
  const inTime = latencies.filter((latency) => latency <= LATE_MS).length;
  const spreads = [...arrivals.values()]
    .map((times) => Math.max(...times) - Math.min(...times)).sort(byNumber);
  const slowestBalls = [...slowest].sort((a, b) => b[1].latency - a[1].latency).slice(0, 3)
    .map(([seq, { latency, createdAt }]) =>
      `seq ${seq} ${ms(latency)} (${new Date(createdAt).toISOString().slice(11, 19)})`).join(', ');
  const sum = (field) => clients.reduce((n, client) => n + client[field], 0);
  const lost = sum('lostConnections');
  const failed = sum('failedConnects');
  const share = latencies.length ? ((100 * inTime) / latencies.length).toFixed(2) : '0';

  console.log(`
Balls sent             ${stored.size} (seq ${firstSeq + 1} to ${endSeq})
Deliveries expected    ${total.expected}: ${latencies.length} live, ${total.replayed} replayed
Missing                ${total.missing}
Duplicates             ${total.duplicates}
Out of order           ${total.outOfOrder}
Different from /balls  ${total.different}
Planned drops          ${sum('plannedDrops')}
Lost connections       ${lost}
Failed connects        ${failed}
Clock difference       ${ms(clock.offset)} (shortest round trip ${ms(clock.roundTrip)})
Live latency           p50 ${ms(percentile(latencies, 0.5))}, p95 ${ms(percentile(latencies, 0.95))}, p99 ${ms(percentile(latencies, 0.99))}, max ${ms(latencies.at(-1))}
Live within 1 second   ${share}% (${latencies.length - inTime} late)
Slowest balls          ${slowestBalls}
First to last client   median ${ms(percentile(spreads, 0.5))}, max ${ms(spreads.at(-1))}
`);

  const passed = joined.length === clientCount && stored.size > 0 && latencies.length > 0
    && inTime === latencies.length && lost === 0 && failed === 0
    && total.missing + total.duplicates + total.outOfOrder + total.different === 0;
  console.log(passed ? 'PASS' : 'FAIL');
  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.error('Load test could not finish:', err.message);
  console.log('FAIL');
  process.exit(1);
});
