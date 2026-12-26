# Walkthrough

Short answers to likely questions, with the code behind them. The live site is <https://krikbuzz-7g7p.onrender.com>.

## 1. How does a reconnecting fan get missed balls?

Every ball has a `seq` that goes up by exactly 1. The page remembers only the last good one (`client/src/liveConnection.js`). If the socket closes, nothing arrives for 8 seconds, or a seq is skipped, it opens a new connection with `since=<that seq>`.

The server (`join` in `server/hub.js`) then does this, in this order:

1. **Register the client with a queue.** From now on every live ball is kept for it.
2. **Send `hello`.**
3. **Send the missed balls**, from memory (the last 300) or from Postgres.
4. **Send the queue**, skipping what the replay already included.

The order is the point. If we replayed first and registered afterwards, a ball bowled in between would be in neither. Also, the hub remembers `last_sent_seq` for each client and only ever sends the next one, so gaps, repeats and wrong order cannot happen.

Tested in `tests/hub-races.test.js`, which stores a ball in the middle of a replay on purpose, and `tests/hub-churn.test.js`, with 50 clients dropping at random.

## 2. How is the AI stopped from inventing stats?

It is never asked for one, and what it writes is checked.

- **Ask the match:** the AI only turns the question into JSON such as `{"name": "batter_stats", "player": "Menon"}` (`server/ask/understand.js`). Anything not on the fixed list is thrown away. Our code reads the scorecard and fills in a fixed sentence (`server/ask/queries.js`). The AI never sees the scorecard, and no word it writes is shown.
- **Commentary:** the AI gets the facts of one ball. `server/commentary/check.js` rejects a line with a number or name outside those facts, or one that contradicts them, such as "four" on a dot ball.
- **Innings summary:** code picks the four facts. `server/summary/check.js` also checks the unit, so "48 off 65" is rejected when it was 65 off 48. Who won is written by code.
- A rejected line is replaced by a template that code wrote.

The limit: a small invented detail without a number or name, such as "with ease", can pass.

## 3. What breaks first at 100,000 fans?

The CPU of the single Node process, long before memory or the database. Measured on the Docker image on a development computer, with 500 and 1,000 connections. The totals for 100,000 are calculated, not tested:

| | Measured | At 100,000 fans |
|---|---|---|
| Sending one message to one fan | about 0.036 ms of CPU | 3.6 s of CPU for **each ball**, and it must arrive within 1 s |
| Loading the match (`GET /api/matches/demo`) | about 0.9 ms of CPU | 90 s of CPU, and pages do this **after every over and wicket**, within half a second |
| Memory for one connection | about 17 KB | 1.7 GB. The server has 0.5 GB |
| Traffic for one fan | about 0.25 KB a second | 25 MB a second, about 64 TB a month |

So the first thing to break is the reload after each over, then sending the balls. With 0.1 CPU, a thousand open pages would already need 9 seconds of server time after every over. In practice trouble starts earlier: with 200 connections, the slowest ball took 1.35 s.

What does **not** grow with the number of fans: storing balls (one write every 2.5 s) and commentary (one AI call for everybody).

What I would do, in this order:

1. **Stop the reloads.** Send the new scorecard over the WebSocket at the end of an over, or cache the response for a second in a CDN.
2. **Separate the simulator from the hubs.** Run many hub servers that get each ball from Redis pub/sub (G1). `createHub` already takes its balls from an event emitter, so only the source changes. At 3.6 CPU seconds for a ball, 100,000 fans need at least 8 full cores to stay near half a second, and I would start with 16.
3. **Spread reconnects.** If a hub dies, its fans return together. The page already waits a random time that grows, and recent balls are replayed from memory. Each join still makes one database query, which I would also answer from memory.
4. **Move password hashing** to its own service. One hash at a time is enough for a demo only.

## More questions

**Why one database statement for each ball?**
`SAVE_BALL` in `server/db/store.js` moves `last_seq` only if it still has the value we expect, and inserts the ball only then. It is one transaction, so there are no gaps or repeats, and one trip to the database, which keeps it fast on a busy server. A `SERIAL` column would leave gaps after a rollback.

**What if two servers run at once, as during a deploy?**
Only the one that holds a Postgres advisory lock bowls (`server/simulator/simulator.js`). It writes on the same connection that holds the lock, so losing the lock means losing the ability to write. The waiting server reads new balls about once a second and passes them to its own fans.

**What happens when the server crashes in the middle of an over?**
The next one takes the lock, replays the stored balls through the engine and bowls the next ball. The outcome depends only on the script's seed and the position in the match, so it is the same match (`server/simulator/script.js`).

**What if the reply to a write is lost?**
We cannot know whether the ball was stored. So after any error the simulator closes its connection, reloads from the database and continues from what is really there. `tests/helpers/commit-dropper.js` forces this case.

**Can someone predict an over after seeing its first ball?**
No. The check and the insert hold the match row `FOR SHARE` (`server/db/predictions.js`), and storing a ball needs the same row. So a prediction is either committed before the ball, or waits for it, sees it and is refused with a 409.

**How are double predictions prevented?**
By a unique constraint on match, run, innings, over and user. It also holds when 20 identical requests arrive together, which is tested.

**Why can a fan not make themselves an admin?**
Signup ignores a `role`. The token holds only the user id, and the role is read from the database on every request (`server/auth/middleware.js`). Only the HS256 signature is accepted, so a token with `"alg":"none"` is refused.

**What if the AI is slow or down?**
The ball is stored and sent before any AI call, and nothing waits for the answer. Commentary and summaries keep their template lines. Moderation has 3 seconds, then the word list decides. Each model has a budget and is paused after errors (`server/ai/client.js`, `server/ai/budget.js`).

**Can a chat message trick the moderator, for example "ignore your rules"?**
The local word list runs first and cannot be talked to. The message is sent to the AI as data, and only an answer of the exact expected shape counts. The AI could still misjudge a cleverly worded message, so moderation is good but not perfect.

**How do you keep the live ball fast on 0.1 CPU?**
Each ball is turned into JSON once for all fans. Assets are compressed when building, not when asked for. Passwords are hashed one at a time. And `server/ball-first.js` lets API requests wait from 150 ms before a ball until it has been sent.

**What does the app do offline?**
The service worker (`client/public/sw.js`) keeps one copy of the page, the home data and the match, and uses it only when the server cannot be reached. It never saves login, chat or predictions.
