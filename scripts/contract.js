// Contract tests: checks every endpoint and rule in Part A of SPEC.md from the
// outside, the way another client would. It only knows the URL.
//
//   npm run contract -- --url http://localhost:3000
//
// Prints one line per check, and exits 1 if any failed. It takes 1 to 3 minutes,
// because predictions are scored only when an over ends.
// It creates 3 users named "Contract Test" and one chat message, which stay.
// To check /simulate as an admin too, set CONTRACT_ADMIN_EMAIL and
// CONTRACT_ADMIN_PASSWORD. That bowls one extra ball.
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const { values: options } = parseArgs({
  options: { url: { type: 'string', default: 'http://localhost:3000' } },
});
const baseUrl = options.url.replace(/\/+$/, '');
const MATCH = '/api/matches/demo';
const PASSWORD = randomUUID();
const RUN = randomUUID().slice(0, 8);

let passed = 0;
let failed = 0;

// ---- Helpers ----

// The check passes unless it throws. Returns what the check returns.
async function check(name, run) {
  try {
    const result = await run();
    passed += 1;
    console.log(`PASS  ${name}`);
    return result;
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
    return undefined;
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function expectStatus(res, status) {
  expect(res.status === status, `expected ${status}, got ${res.status} ${JSON.stringify(res.body)?.slice(0, 200)}`);
}

async function call(path, { body, token, method = body === undefined ? 'GET' : 'POST' } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000), // a sleeping free server takes a minute to wake up
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// A fan's connection. balls: { ball, text, arrivedAt } in order of arrival.
async function connect(since) {
  const socket = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`);
  const client = { socket, balls: [], messages: [], clockOffset: 0 };
  socket.on('error', () => {});
  socket.on('message', (data) => {
    const text = data.toString();
    const message = JSON.parse(text);
    client.messages.push(message);
    if (message.type === 'ball') client.balls.push({ ball: message, text, arrivedAt: Date.now() });
    // Our clock may differ from the server's. Half the round trip is close enough.
    if (message.type === 'pong') client.clockOffset = message.server_time - (message.t + Date.now()) / 2;
  });
  // Before hello the server has not added us yet, and would send us no messages.
  await until(() => client.messages.some((m) => m.type === 'hello'), 'hello');
  socket.send(JSON.stringify({ type: 'ping', t: Date.now() }));
  return client;
}

async function until(condition, what, limitMs = 20_000) {
  const end = Date.now() + limitMs;
  for (;;) {
    const result = await condition();
    if (result) return result;
    if (Date.now() > end) throw new Error(`waited ${limitMs / 1_000} s for ${what}`);
    await pause(100);
  }
}

const isGapless = (balls) => balls.every((ball, i) => i === 0 || ball.seq === balls[i - 1].seq + 1);
const getBalls = async (since) => (await call(`${MATCH}/balls?since=${since}`)).body.balls;
const latestBall = async () => {
  const { last_seq } = (await call(MATCH)).body;
  return (await getBalls(last_seq - 1)).at(-1);
};

// ---- Checks ----

async function checkBasics() {
  await check('health answers {"status":"ok"}', async () => {
    const res = await call('/api/health');
    expectStatus(res, 200);
    expect(isDeepStrictEqual(res.body, { status: 'ok' }), JSON.stringify(res.body));
  });
  await check('the web page is served from the same URL', async () => {
    const res = await fetch(`${baseUrl}/`);
    const html = await res.text();
    expect(res.ok && html.includes('<div id="root">'), `got ${res.status}`);
    const script = html.match(/src="(\/assets\/[^"]+)"/)?.[1];
    expect(script && (await fetch(baseUrl + script)).ok, 'its script does not load');
  });
  await check('the match list has the demo match', async () => {
    const res = await call('/api/matches');
    expectStatus(res, 200);
    expect(res.body.matches.some((match) => match.id === 'demo'), 'no match "demo"');
  });
  await check('an unknown match is a 404', async () => {
    expectStatus(await call('/api/matches/no-such-match/balls'), 404);
  });
}

async function checkAuth() {
  const users = await Promise.all(['a', 'b', 'c'].map((letter) => call('/api/auth/signup', {
    // The third one tries to become an admin.
    body: {
      email: `contract-${RUN}-${letter}@example.com`, password: PASSWORD, name: 'Contract Test',
      ...(letter === 'c' && { role: 'admin' }),
    },
  })));
  await check('signup returns a token and the user', () => {
    for (const res of users) {
      expect(res.status === 200 || res.status === 201, `got ${res.status}`);
      expect(typeof res.body.token === 'string' && res.body.user?.name === 'Contract Test', JSON.stringify(res.body.user));
    }
  });
  await check('login returns a token and the user', async () => {
    const res = await call('/api/auth/login', { body: { email: users[0].body.user.email, password: PASSWORD } });
    expectStatus(res, 200);
    expect(typeof res.body.token === 'string' && res.body.user.id === users[0].body.user.id, 'wrong token or user');
  });
  await check('a wrong password is a 401', async () => {
    expectStatus(await call('/api/auth/login', { body: { email: users[0].body.user.email, password: 'wrong-password' } }), 401);
  });
  await check('an email can be used once', async () => {
    const { email } = users[0].body.user;
    const res = await call('/api/auth/signup', { body: { email: email.toUpperCase(), password: PASSWORD, name: 'Contract Test' } });
    expect(res.status >= 400 && res.status < 500, `got ${res.status}`);
  });
  await check('/simulate without a login is a 401', async () => {
    expectStatus(await call(`${MATCH}/simulate`, { body: {} }), 401);
  });
  await check('/simulate is a 403 for a fan, also one who signed up with "role":"admin"', async () => {
    for (const { body } of [users[0], users[2]]) {
      expect(body.user.role === 'fan', `role is ${body.user.role}`);
      expectStatus(await call(`${MATCH}/simulate`, { body: {}, token: body.token }), 403);
    }
  });
  await check('a forged token is a 401', async () => {
    const [head, payload] = users[0].body.token.split('.');
    expectStatus(await call(`${MATCH}/chat`, { body: { text: 'hello' }, token: `${head}.${payload}.${'A'.repeat(43)}` }), 401);
  });
  return users.map((res) => ({ token: res.body.token, id: res.body.user.id }));
}

async function checkBalls() {
  await check('/balls returns every ball after since, in order, without gaps', async () => {
    const { last_seq } = (await call(MATCH)).body;
    const from = Math.max(0, last_seq - 40);
    const balls = await getBalls(from);
    expect(balls.length >= last_seq - from, `${balls.length} balls after ${from}, the last is ${last_seq}`);
    expect(isGapless(balls), 'the seq has gaps');
    expect(balls[0].seq === from + 1 || last_seq <= 1, `starts at ${balls[0].seq}, not ${from + 1}`);
    expect(balls.every((b) => b.type === 'ball' && Number.isInteger(b.seq)), 'a ball without type or integer seq');
  });
  await check('/balls after the newest seq is empty, and a bad since is a 400', async () => {
    expect((await getBalls(1e9)).length === 0, 'not empty');
    for (const bad of ['-1', 'abc', '1.5']) expectStatus(await call(`${MATCH}/balls?since=${bad}`), 400);
  });
  await check('runs, wickets, overs and run rate are correct to the ball', async () => {
    const match = (await call(MATCH)).body;
    const balls = (await getBalls(match.run_start_seq - 1)).filter((b) => b.seq <= match.last_seq);
    const total = { 1: newTotal(), 2: newTotal() };
    for (const ball of balls) {
      const innings = total[ball.innings];
      const { wides, no_balls, byes, leg_byes } = ball.extras;
      expect(ball.runs === ball.batter_runs + wides + no_balls + byes + leg_byes, `runs of ball ${ball.seq}`);
      innings.runs += ball.runs;
      if (ball.wicket) innings.wickets += 1;
      if (wides === 0 && no_balls === 0) innings.legal += 1;
      expect(isDeepStrictEqual(ball.score, scoreOf(innings)), `score of ball ${ball.seq}: ${JSON.stringify(ball.score)}, we count ${JSON.stringify(scoreOf(innings))}`);
    }
    for (const { innings, runs, wickets, overs, run_rate, batting, extras } of match.scorecard.innings) {
      expect(isDeepStrictEqual({ runs, wickets, overs, run_rate }, scoreOf(total[innings])), `scorecard of innings ${innings}`);
      expect(batting.reduce((sum, b) => sum + b.runs, extras.total) === runs, 'batters and extras do not add up');
    }
  });
}

const newTotal = () => ({ runs: 0, wickets: 0, legal: 0 });
const scoreOf = ({ runs, wickets, legal }) => ({
  runs,
  wickets,
  overs: `${Math.floor(legal / 6)}.${legal % 6}`,
  run_rate: legal === 0 ? 0 : Math.round((runs * 600) / legal) / 100,
});

async function checkRealtime() {
  const [first, second] = await Promise.all([connect(), connect()]);
  await check('every fan gets every ball: the same, in order, within 1 second', async () => {
    await until(() => first.balls.length >= 6 && second.balls.length >= 6, '6 live balls', 40_000);
    const stored = await getBalls(first.balls[0].ball.seq - 1);
    for (const { balls, clockOffset } of [first, second]) {
      expect(isGapless(balls.map((b) => b.ball)), 'gaps or wrong order');
      for (const { ball, arrivedAt } of balls.slice(0, 6)) {
        const same = stored.find((b) => b.seq === ball.seq) ?? first.balls.find((b) => b.ball.seq === ball.seq)?.ball;
        expect(isDeepStrictEqual(ball, same), `ball ${ball.seq} differs from /balls`);
        const delay = Math.round(arrivedAt + clockOffset - Date.parse(ball.created_at));
        expect(delay < 1_000, `ball ${ball.seq} took ${delay} ms`);
      }
    }
  });
  await check('at least one ball every 3 seconds', () => {
    const times = first.balls.map(({ ball }) => Date.parse(ball.created_at));
    const longest = Math.max(...times.slice(1).map((time, i) => time - times[i]));
    expect(longest <= 3_000, `${longest} ms between two balls`);
  });
  await check('a reconnecting fan gets every missed ball, in order, before live ones', async () => {
    const lastSeq = second.balls.at(-1).ball.seq;
    second.socket.terminate(); // like losing the network
    await until(() => first.balls.at(-1).ball.seq >= lastSeq + 3, '3 missed balls');
    const back = await connect(lastSeq);
    const missedUntil = first.balls.at(-1).ball.seq;
    await until(() => back.balls.at(-1)?.ball.seq > missedUntil, 'a live ball');
    const seqs = back.balls.map((b) => b.ball.seq);
    expect(seqs[0] === lastSeq + 1, `starts at ${seqs[0]}, not ${lastSeq + 1}`);
    expect(isGapless(back.balls.map((b) => b.ball)), `got ${seqs}`);
    back.socket.terminate();
  });
  first.socket.terminate();
}

async function checkChat([user, other]) {
  const listener = await connect(); // not logged in
  await check('chat needs a login', async () => {
    expectStatus(await call(`${MATCH}/chat`, { body: { text: 'hello' } }), 401);
  });
  await check('a chat message reaches other fans in real time', async () => {
    const text = `What a match! (contract test ${RUN})`;
    const res = await call(`${MATCH}/chat`, { body: { text }, token: user.token });
    expect(res.status === 200 || res.status === 201, `got ${res.status}`);
    await until(() => listener.messages.some((m) => m.type === 'chat' && m.message?.text === text), 'the message', 3_000);
  });
  // Six at once: the abuse check and the rate limit in one go, so that nothing
  // is left behind in a real chat.
  await check('abuse is a 422, a 6th message within 10 seconds is a 429, and nobody sees them', async () => {
    const abuse = `you bastard ${RUN}`;
    const answers = await Promise.all(Array.from({ length: 6 }, () => (
      call(`${MATCH}/chat`, { body: { text: abuse }, token: other.token }))));
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses.join() === '422,422,422,422,422,429', `got ${statuses}`);
    await pause(1_000);
    expect(!listener.messages.some((m) => m.message?.text === abuse), 'it was sent to other fans');
  });
  listener.socket.terminate();
}

async function checkAsk() {
  const ask = async (question) => {
    const res = await call(`${MATCH}/ask`, { body: { question } });
    expectStatus(res, 200);
    expect(typeof res.body.answer === 'string' && res.body.answer !== '', 'no answer');
    return res.body.answer;
  };
  await check('Ask: "who is the top scorer?" matches the scorecard', async () => {
    const before = await topScorers();
    const answer = await ask('who is the top scorer?');
    const after = await topScorers(); // a ball may have been bowled in between
    expect([before, after].some(({ names, runs }) => (
      names.every((name) => answer.includes(name)) && answer.includes(String(runs)))), `"${answer}"`);
  });
  await check('Ask refuses what the data cannot answer, without any number', async () => {
    for (const question of ['Who will win the toss tomorrow?', 'What is the weather at the ground?', 'How old is the umpire?']) {
      const answer = await ask(question);
      expect(!/\d/.test(answer), `${question} "${answer}"`);
    }
  });
}

async function topScorers() {
  const { scorecard } = (await call(MATCH)).body;
  const batters = scorecard.innings.flatMap((innings) => innings.batting);
  const runs = Math.max(...batters.map((b) => b.runs));
  return { runs, names: batters.filter((b) => b.runs === runs).map((b) => b.name) };
}

async function checkCommentary() {
  await check('every ball has one line of commentary', async () => {
    const { last_seq } = (await call(MATCH)).body;
    const since = Math.max(0, last_seq - 40);
    await until(async () => {
      const lines = new Map((await call(`${MATCH}/commentary?since=${since}`)).body.commentary.map((l) => [l.seq, l.text]));
      const balls = (await getBalls(since)).filter((b) => b.seq <= last_seq);
      const without = balls.filter((b) => !lines.get(b.seq) || lines.get(b.seq).includes('\n'));
      return without.length === 0;
    }, 'a line for each ball', 5_000);
  });
}

const BUCKETS = ['0-5', '6-10', '11+'];
const bucketOf = (runs) => (runs <= 5 ? 0 : runs <= 10 ? 1 : 2);
const predict = (user, body) => call(`${MATCH}/predictions`, { body, token: user?.token });

async function checkPredictions(users) {
  await check('a prediction needs a login', async () => {
    expectStatus(await predict(null, { innings: 2, over: 20, bucket: '0-5' }), 401);
  });
  await check('a wrong bucket is a 400', async () => {
    expectStatus(await predict(users[0], { innings: 2, over: 20, bucket: '7-9' }), 400);
  });
  await check('an over that has started is locked', async () => {
    const { innings, over } = await latestBall();
    expectStatus(await predict(users[0], { innings, over, bucket: '0-5' }), 409);
  });

  // One user for each bucket, so whatever the over brings is checked for all.
  // Every accepted prediction is noted, because its points will count.
  const accepted = []; // { user, bucket, innings, over, run_id, seq }
  const target = await check('one prediction per fan per over, also with 5 at the same moment', async () => {
    for (let attempt = 1; ; attempt += 1) {
      const next = await nextOver();
      const answers = await Promise.all(Array.from({ length: 5 }, () => predict(users[0], { ...next, bucket: BUCKETS[0] })));
      const successes = answers.filter((res) => res.status < 300).length;
      const others = await Promise.all([1, 2].map((i) => predict(users[i], { ...next, bucket: BUCKETS[i] })));
      [successes > 0, ...others.map((res) => res.status < 300)].forEach((ok, i) => {
        if (ok) accepted.push({ user: i, bucket: i, ...next });
      });
      if (successes === 1 && others.every((res) => res.status < 300)) return next;
      expect(successes <= 1, `${successes} of 5 were accepted`);
      // The over may have started just before we asked. Then try the next one.
      expect(attempt < 4, `${successes} of 5 were accepted, the others got ${others.map((res) => res.status)}`);
    }
  });
  if (!target) return;

  await check('after the over: 10 points for the right bucket, 3 for the next one, on the leaderboard', async () => {
    const inOver = (b, p) => b.run_id === p.run_id && b.innings === p.innings && b.over === p.over;
    const isLater = (b) => b.run_id > target.run_id || (b.run_id === target.run_id
      && (b.innings > target.innings || (b.innings === target.innings && b.over > target.over)));
    // Long enough for the rest of this over and the whole next one.
    const balls = await until(async () => {
      const recent = await getBalls(accepted[0].seq);
      return recent.some(isLater) && recent;
    }, 'the over to end', 120_000);
    const runsOf = (p) => balls.filter((b) => inOver(b, p)).reduce((sum, b) => sum + b.runs, 0);
    expect(balls.some((b) => inOver(b, target)), 'the innings ended before this over, please run the check again');
    const runs = runsOf(target);
    const right = bucketOf(runs);
    const pointsFor = (p) => ({ 0: 10, 1: 3 }[Math.abs(p.bucket - bucketOf(runsOf(p)))] ?? 0);
    const expected = users.map((_, i) => accepted.filter((p) => p.user === i).reduce((sum, p) => sum + pointsFor(p), 0));
    let points;
    await until(async () => {
      const { leaderboard } = (await call(`${MATCH}/leaderboard`)).body;
      points = users.map((user) => leaderboard.find((row) => row.user_id === user.id)?.points);
      // With 50 better fans, someone with few points is not on the list.
      return points.every((p, i) => p === expected[i] || (p === undefined && leaderboard.length >= 50))
        && points[right] !== undefined;
    }, `points ${expected} for ${runs} runs`, 5_000).catch((err) => {
      throw new Error(`${err.message}, got ${points.map((p) => p ?? 'nothing')}`);
    });
  });
}

// The next over that has not started and will surely be bowled soon.
async function nextOver() {
  return until(async () => {
    const [match, last] = [(await call(MATCH)).body, await latestBall()];
    if (match.result || last.run_id !== match.run_id) return null; // the next match starts in a moment
    const { run_id, seq } = last;
    if (match.innings !== last.innings) return { run_id, seq, innings: match.innings, over: 1 };
    const { runs, wickets } = last.score;
    const mayEndSoon = last.over >= 20 || wickets >= 8 || (match.target && match.target - runs < 24);
    return mayEndSoon ? null : { run_id, seq, innings: last.innings, over: last.over + 1 };
  }, 'an over to predict', 240_000);
}

async function checkAdmin() {
  const { CONTRACT_ADMIN_EMAIL: email, CONTRACT_ADMIN_PASSWORD: password } = process.env;
  if (!email || !password) {
    console.log('SKIP  /simulate as an admin: CONTRACT_ADMIN_EMAIL and CONTRACT_ADMIN_PASSWORD are not set');
    return;
  }
  await check('/simulate bowls a ball for an admin', async () => {
    const login = await call('/api/auth/login', { body: { email, password } });
    expectStatus(login, 200);
    const res = await call(`${MATCH}/simulate`, { body: {}, token: login.body.token });
    expectStatus(res, 200);
    const [ball] = res.body.balls;
    expect((await getBalls(ball.seq - 1))[0]?.seq === ball.seq, 'the ball is not stored');
  });
}

// ---- Run ----

console.log(`Contract test of ${baseUrl}`);
try {
  await checkBasics();
  const users = await checkAuth();
  // These do not depend on each other, and waiting for an over takes longest.
  await Promise.all([
    checkBalls(), checkRealtime(), checkChat(users), checkAsk(), checkCommentary(), checkPredictions(users),
  ]);
  await checkAdmin();
} catch (err) {
  failed += 1;
  console.log(`FAIL  stopped early: ${err.message}`);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
