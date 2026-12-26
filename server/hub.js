// Sends every ball to every connected client, and replays what a client missed.
//
// The one rule: after last_sent_seq, a client is only ever sent last_sent_seq + 1.
// That is what makes gaps, duplicates and reordering impossible. (One exception:
// balls deleted by retention cannot be sent, so a replay starts at the oldest.)
import { findMatch, getBallsSince, listMatchIds } from './db/store.js';

const RECENT_BALLS = 300; // kept in memory per match, more than one whole run
const REPLAY_BATCH = 100;
const MAX_BUFFERED_BYTES = 256 * 1024; // far more than a healthy client ever has waiting

export function createHub(pool, events) {
  const rooms = new Map(); // match id -> room
  const onBall = (ball) => {
    const room = rooms.get(ball.match_id);
    if (!room) return;
    // One ball at a time per match, because filling a gap has to wait for the DB.
    room.work = room.work
      .then(() => acceptBall(room, ball))
      .catch((err) => console.error('Could not broadcast a ball:', err));
  };

  // Loads the recent balls of every match. Call it before accepting clients.
  async function start() {
    for (const matchId of await listMatchIds(pool)) {
      const { last_seq } = await findMatch(pool, matchId);
      const room = { matchId, clients: new Set(), recent: [], last_seq: 0, work: Promise.resolve() };
      const balls = await getBallsSince(pool, matchId, last_seq - RECENT_BALLS);
      for (const ball of balls) remember(room, ball);
      rooms.set(matchId, room);
    }
    events.on('ball', onBall);
  }

  function stop() {
    events.off('ball', onBall);
  }

  // ---- Live balls ----

  async function acceptBall(room, ball) {
    if (ball.seq <= room.last_seq) return;
    let balls = [ball];
    if (ball.seq > room.last_seq + 1) {
      // Another server stored balls that were never announced here, for example
      // during a deploy. Fetch them once for everybody. If that fails, each
      // client sees the gap below and fetches for itself.
      try {
        balls = await getBallsSince(pool, room.matchId, room.last_seq);
      } catch (err) {
        console.error('Could not fetch missed balls:', err.message);
      }
    }
    for (const next of balls) {
      const entry = remember(room, next);
      for (const client of room.clients) deliver(client, entry);
    }
  }

  // Keeps the ball as ready-to-send bytes, so it is turned into JSON only once
  // however many clients there are.
  function remember(room, ball) {
    const entry = { seq: ball.seq, data: encode(ball) };
    if (ball.seq !== room.last_seq + 1) room.recent = []; // recent never has a gap in it
    room.recent.push(entry);
    if (room.recent.length > RECENT_BALLS) room.recent.shift();
    room.last_seq = ball.seq;
    return entry;
  }

  function deliver(client, entry) {
    if (client.queue) {
      client.queue.push(entry); // still catching up: this ball waits its turn
    } else if (entry.seq > client.last_sent_seq + 1) {
      client.queue = [entry];
      catchUp(client, entry.seq - 1);
    } else {
      sendBall(client, entry);
    }
  }

  // ---- Joining and replay ----

  // since: the last seq the client has, or null for live balls only.
  // match: a fresh findMatch row. Returns false if the match is not known here.
  function join(socket, match, since) {
    const room = rooms.get(match.id);
    if (!room) return false;

    // The order below is what makes a reconnect safe.
    //
    // 1. Register first, with a queue. From this moment every live ball is kept
    //    for this client. If we replayed first and registered after, a ball
    //    bowled in between would be in neither the replay nor the live feed.
    const newest = Math.max(match.last_seq, room.last_seq);
    const client = {
      room,
      socket,
      last_sent_seq: since === null ? newest : Math.min(since, newest),
      queue: [],
    };
    room.clients.add(client);
    socket.on('close', () => {
      room.clients.delete(client);
      client.queue = null;
    });

    // 2. Say hello.
    send(client, encode({ type: 'hello', last_seq: newest, oldest_seq: match.oldest_seq }));

    // 3. Send the missed balls, and only then 4. the queue.
    catchUp(client, newest);
    return true;
  }

  async function catchUp(client, upToSeq) {
    try {
      await sendMissed(client, upToSeq);
      // Balls bowled during the replay may have been part of it too: a database
      // batch includes whatever is stored by then. sendBall skips those.
      while (client.queue?.length > 0) {
        await sendMissed(client, client.queue[0].seq - 1);
        if (client.queue) sendBall(client, client.queue.shift());
      }
      // No await since the queue was seen empty, so no ball can slip in here.
      client.queue = null;
    } catch (err) {
      console.error('Replay failed:', err.message);
      client.socket.terminate(); // it reconnects with its last seq and tries again
    }
  }

  // Sends stored balls until the client has everything up to upToSeq. It waits
  // for each batch to leave before loading the next, so a long replay neither
  // fills memory nor holds up live balls for others.
  async function sendMissed(client, upToSeq) {
    while (isOpen(client) && client.last_sent_seq < upToSeq) {
      const batch = await nextBatch(client);
      const last = batch.pop();
      if (!last) return;
      for (const entry of batch) sendBall(client, entry);
      await new Promise((sent) => sendBall(client, last, sent));
    }
  }

  // From memory when it reaches back far enough, otherwise from the database.
  async function nextBatch({ room, last_sent_seq }) {
    const [first] = room.recent;
    if (first?.seq <= last_sent_seq + 1 && last_sent_seq < room.last_seq) {
      const from = last_sent_seq + 1 - first.seq;
      return room.recent.slice(from, from + REPLAY_BATCH);
    }
    const balls = await getBallsSince(pool, room.matchId, last_sent_seq, REPLAY_BATCH);
    return balls.map((ball) => ({ seq: ball.seq, data: encode(ball) }));
  }

  // ---- Sending ----

  function sendBall(client, entry, onSent) {
    if (entry.seq <= client.last_sent_seq) return onSent?.();
    client.last_sent_seq = entry.seq;
    send(client, entry.data, onSent);
  }

  // onSent is always called, also when the socket has closed or closes later.
  function send({ socket }, data, onSent) {
    if (socket.readyState === socket.OPEN && socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      // Too slow to keep up. Holding ever more data for one client would hurt
      // everyone; it can reconnect with its last seq and miss nothing.
      socket.terminate();
    }
    if (socket.readyState !== socket.OPEN) return onSent?.();
    socket.send(data, { binary: false }, onSent);
  }

  // Sends other messages to everyone watching a match, straight away. Several
  // messages leave in one write per client, which is far cheaper than one each.
  function broadcast(matchId, ...messages) {
    const data = messages.map(encode);
    for (const client of rooms.get(matchId)?.clients ?? []) {
      const connection = client.socket._socket; // the TCP socket, null once closed
      connection?.cork();
      for (const bytes of data) send(client, bytes);
      connection?.uncork();
    }
  }

  function clientCount() {
    return [...rooms.values()].reduce((total, room) => total + room.clients.size, 0);
  }

  return { start, stop, join, broadcast, clientCount };
}

function isOpen({ socket }) {
  return socket.readyState === socket.OPEN;
}

function encode(message) {
  return Buffer.from(JSON.stringify(message));
}
