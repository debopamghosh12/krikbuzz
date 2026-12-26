# Krikbuzz Live

A real-time cricket match centre. See [SPEC.md](SPEC.md) for the API contract.

Built so far: an always-live demo match (scoring engine, simulator, storage), the match API, live balls over WebSocket with replay, sign up and log in with roles, predictions with a live leaderboard, moderated fan chat, AI commentary, "Ask the match", and a mobile-first page.

<img src="docs/screenshots/phone-light-six.png" width="240" alt="Phone, light theme: a six on the scoreboard"> <img src="docs/screenshots/phone-light-predict.png" width="240" alt="Phone: predicting the next over"> <img src="docs/screenshots/phone-dark-scorecard.png" width="240" alt="Phone, dark theme: the scorecard">

## Run locally

Needs Node 20.19+ and Docker (for Postgres only).

```sh
npm install
cp .env.example .env
npm run db:up      # Postgres on localhost:15432
npm run build      # build the client
npm start          # migrations, then the server on http://localhost:3000
```

For client work with hot reload, run `npm run dev:server` and `npm run dev:client` in two terminals.

## Test

```sh
npm run db:up
npm test
```

Tests create and drop their own databases. Set `TEST_DATABASE_URL` to use another Postgres; its user must be allowed to create databases.

### Load test

```sh
npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 120 --churn 10
```

Connects all the clients first, then makes `--churn` of them drop without warning and reconnect, and compares what each one received with `GET /balls`. It passes only if deliveries equal balls x clients, no ball is missing, repeated, changed or out of order, every live ball arrives within 1 second, and nobody is disconnected unexpectedly. `--runs 5` repeats the test and ends with one summary line per run.

`--signups 20` also makes 20 new users sign up at once half-way. They stay in the database.

`--predict` signs every client up first, then makes each one predict every next over and read its points after it, as the page does. `--chat` makes each client send a chat message every 10 seconds, and `--ask` a question. `--every 30` changes the 10 seconds. Those users, predictions and messages stay in the database too, and show on the page, so use it only on a test database.

To test a server in Docker Desktop, run the load test in a container too. Docker's clock can drift from the computer's by half a second within a minute, which shows up as false latency.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATABASE_URL` | required | Postgres connection string |
| `JWT_SECRET` | required | Signs login tokens. At least 32 random characters. Changing it logs everyone out |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | The admin account, created or updated at startup |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | none | Optional AI keys. See [AI](#ai) |
| `BALL_INTERVAL_MS` | `2500` | Time between simulated balls |
| `WS_PING_INTERVAL_MS` | `30000` | How often WebSocket clients are pinged |

## Deploy

Any host that runs a Dockerfile and supports WebSockets will work.

1. Create a Postgres database on the host and copy its connection string.
2. Create a web service from this repository, using the `Dockerfile`.
3. Set `DATABASE_URL`. Use a direct connection, not a transaction pooler such as PgBouncer, because the simulator holds a session lock. Add `?sslmode=require` if the provider needs TLS. Most hosts set `PORT` themselves.
4. Set `JWT_SECRET` to a random text of at least 32 characters. The server does not start without it. For an admin account, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` too.
5. Set the health check path to `/api/health`.
6. Open the site. The status should turn to `Live` within a few seconds, and the score should change with every ball.

The container runs migrations and then starts the server. Use a plan that does not sleep when idle, because the demo match must always be live.

To try the image locally:

```sh
docker build -t krikbuzz-live .
docker run --rm -p 3000:3000 --network krikbuzz_default \
  -e JWT_SECRET=local-development-only-change-this-secret \
  -e DATABASE_URL=postgres://krikbuzz:krikbuzz@postgres:5432/krikbuzz krikbuzz-live
```

## How the live match works

- Every 2.5 seconds the simulator picks a delivery from the current script, applies it with the scoring engine and stores it. There are 12 scripts, played in rotation.
- `seq` goes up by exactly 1 per ball and never resets. A ball is stored by one SQL statement that moves `last_seq` only if it is still the value we expect, which also locks the match row, and inserts the ball only then. So there are no gaps or duplicates. One statement is one transaction and one trip to the database, which keeps a ball fast on a busy server.
- One simulator runs across all instances. It holds a Postgres advisory lock on its own connection and writes balls on that same connection. If the connection drops, the lock and the ability to write go together, and any instance can take over.
- After a restart or an error, it replays the stored balls and carries on with the next one. Missed ticks are not made up.

### How a reconnecting fan gets missed balls

`server/hub.js` sends each new ball to everyone watching. For a client that connects with `since=<its last seq>`:

1. The hub registers it first and starts queueing live balls for it. If it replayed first and registered afterwards, a ball bowled in between would be lost.
2. It sends `hello`.
3. It sends every ball after `since`, from memory (the last 300 balls) or from the database.
4. It sends the queue, skipping any ball the replay already included. From then on balls go straight through.

The hub remembers the last seq it sent to each client and only ever sends the next one. If a live ball arrives with a gap before it, the missing balls are fetched first. That covers a deploy, when the old server is still bowling and the new one already has clients: the new server also announces the balls the old one stores, about once a second.

On the client, `client/src/liveConnection.js` remembers the seq of the last good ball. If the connection closes, nothing arrives for 8 seconds, or a seq is skipped, it drops the socket and connects again with `since=<that seq>`.

### The page

- The scoreboard sticks to the top in every section. Its rows have fixed heights, so nothing moves when a ball arrives. Phones and tablets have tabs at the bottom. From 1024 px, the live feed stays on the left and the other sections open beside it.
- Each ball carries the score but not the batters' and bowler's figures. `scorecardState.js` works those out between two requests for the match, and a test compares it with the real engine for every ball of all 12 scripts.
- Screen readers hear wickets, over results and connection changes, not every ball. Light and dark follow the system, and animations stop with "reduce motion".
- The build compresses the assets once, and `server/client-files.js` sends them that way: 66 KB of JavaScript instead of 247 KB, at no CPU cost.
- The scoreboard numbers use the font Teko (Open Font License), built into the stylesheet.

### Retention

The demo produces about 35,000 balls a day. Sending them all for `since=0` would freeze a small server, and they would slowly fill the database. So only the current run and the 5 before it keep their balls, roughly 1,500 in all. Older balls are deleted in the background when a new run starts. The `match_runs` row of every run, with its script and result, is kept.

`GET /api/matches/:id` returns `oldest_seq`, the first ball still available. Someone who has been away for more than about 50 minutes can miss older runs, but never any of the current match.

### Auth

- Passwords are hashed with bcrypt at cost 10. On a 0.1 CPU server one hash takes over a second and shares the CPU with the live balls, so only one runs at a time. When many people sign up at once they wait in a queue, and the balls keep coming.
- A token only says who the user is. The role is read from the database on every request, so a role change counts at once.
- An unknown email is compared with a dummy hash, so its answer is the same as for a wrong password and takes as long.

### Predictions

- **Locking.** The lock check and the insert are one transaction that holds the match row `FOR SHARE`. Storing a ball updates the same row, which has to wait for that. So a prediction is either committed before the over's first ball, or it waits for that ball, sees it and is refused.
- **One at a time.** Overlapping shared locks could keep a ball waiting, so each server handles one prediction at a time.
- **No double predictions.** A unique constraint on match, run, innings, over and user decides, also when requests arrive together.
- **Scoring.** The server with the simulator lock scores after the ball that ends an over is stored, and the simulator does not wait for it. Each pass scores every unscored prediction whose over is finished. So anything left by a crash is picked up when a simulator takes the lock, and anything left by a database error after the next over.
- Then `over_result` goes to everyone watching, with the top 10 of this match.

### Fan chat

A message goes through these steps, and nothing is stored or shown before the last one:

1. **Rate limit:** 5 messages per user in any 10 seconds. It is counted before anything slow happens, so parallel requests cannot get past it.
2. **Local filter** (`server/chat/filter.js`): blocks clear abuse from a word list. It sees through capitals, repeated letters, spacing, punctuation and swaps such as `@` for `a`. It compares whole words, so Scunthorpe is fine.
3. **AI moderation:** judges what depends on context. The message is sent as data, apart from the instructions. An answer that is not exactly the expected shape is ignored, so a message cannot talk the AI into anything else. It could still fool the AI into allowing it, but the local filter has already run by then.
4. If the AI does not answer within 3 seconds, the local filter's decision stands. Milder or cleverly worded abuse can then get through.

### Commentary

Every ball gets one line, and no ball ever waits for it (`server/commentary/`):

1. When a ball is stored and sent, the simulator says so and carries on. The commentator works on its own, on the connection pool.
2. If the same facts were described before, the AI line comes from the cache. The 12 scripts repeat, so after about 2 hours of play nearly every line does.
3. Otherwise a template line goes out at once, and the ball waits in a queue. Up to 16 balls go to the AI in one call, at most every 40 seconds, and only when 8 are waiting or the oldest has waited 2 minutes. Good lines are kept and replace their templates. Facts whose line was rejected 3 times keep their template for good, so they stop using the quota.

`check.js` decides whether an AI line is good. It knows the facts and rejects what it cannot match with them: a number, a name, "four" on a dot ball, the wrong kind of wicket. It cannot recognise every invented detail, such as where the ball went. The prompt forbids those.

Only the server with the simulator lock does this. Each pass looks for all balls of the match without a line, so whatever a crash left behind is repaired.

### The ball comes first

On 0.1 CPU a burst of requests could hold up a ball by more than a second. Two things prevent that. A ball is stored in one trip to the database, and `server/ball-first.js` makes API requests wait from 150 ms before a ball is due until it has been sent.

### Ask the match: why it cannot invent a number

The AI only chooses which question was asked. `understand.js` gets back something like `{"name": "batter_stats", "player": "Menon"}` and throws away anything of another shape. `queries.js` then reads the scorecard and fills in a fixed sentence. The AI never sees the scorecard, and nothing it writes is shown.

Behind Render, `req.ip` would be a proxy's address and all guests would share one limit. `server/proxies.js` lists the proxies to skip.

### AI

The app runs fully without AI keys. With them, `server/ai/client.js` asks the models below. Moderation and Ask try three, in this order: `gemini-3.1-flash-lite`, then `openai/gpt-oss-20b` and `openai/gpt-oss-120b` on Groq. Each gets half of the time left, so of moderation's 3 seconds Gemini gets 1.5. A model that is paused or out of budget is skipped at once.

- **Privacy:** the text of chat messages is sent to Google or Groq for moderation, and the text of questions to understand them, without the sender's name, email or id. On Gemini's free tier, Google may use it to improve its products. Chat text is never logged.
- **Quotas:** each model has its own limit per minute and per day, set in `.env` (see `.env.example`). Commentary has its own model and no fallback, so it cannot use up the quota for chat. After a 429, a 403 or 3 errors in a row, a model is paused for a minute, and longer each time.
- **Startup:** the server reads each provider's model list once while it starts. The first `fetch` is expensive on 0.1 CPU, and during a match it made balls more than a second late.
- **Models:** the IDs were checked in the providers' docs on 26 December 2026. Models retire, so run the check below when AI stops answering.

`npm run ai:check` makes about 26 real calls (14 with `-- --quick`) with the keys in `.env`. It shows whether the models exist and answer as expected, 12 real commentary lines, and the answers to 8 questions.

## Scoring rules

T20: 20 overs, 10 wickets, two innings. The first team listed bats first, and each team's first two players open.

Not modelled:

- Free hits: the ball after a no-ball is an ordinary ball.
- Super overs: a tie is a final result.
- Retired batters, substitutes, penalty runs, and a bowler replaced during an over.
- Fours that were all run: 4 off the bat always counts as a four, and 6 as a six.

## Folders

- `server/`: Express app, WebSocket endpoint, config and start script
- `server/routes/`: match, auth, prediction, chat and ask API
- `server/db/`: migration runner, SQL migrations, connection pool, and the queries: `store.js` for matches, `users.js`, `predictions.js`, `chat.js`, `commentary.js`
- `server/engine/`: scoring engine. `match.js` applies balls, `checks.js` rejects impossible ones, `views.js` builds the JSON shapes
- `server/simulator/`: `script.js` decides each ball, `play.js` applies and stores it, `simulator.js` runs the clock and holds the lock
- `server/auth/`: password hashing, tokens, middleware, login limit and admin setup
- `server/predictions/`: `rules.js` holds buckets and points, `scorer.js` scores finished overs and announces them
- `server/chat/`: word list, local filter and moderation
- `server/commentary/`: `facts.js` has a ball's facts and the template lines, `ai-lines.js` the prompt, `check.js` accepts or rejects AI lines, `commentator.js` runs it all
- `server/ask/`: `understand.js` turns a question into queries with AI, `keywords.js` without, `queries.js` answers them, `players.js` finds the player that is meant
- `server/ball-first.js`: makes other work wait while a ball is due
- `server/match-detail.js`: reads the scorecard, for the match and ask routes
- `server/numbers.js`: turns number words into digits
- `server/ai/`: `client.js` calls the AI models, `budget.js` keeps to their limits
- `server/rate-limit.js`: limits actions per user or address
- `server/queue.js`: runs jobs one at a time, for password hashes and predictions
- `server/ws.js`, `server/hub.js`: WebSocket connections, and live balls and replay
- `scripts/`: load test and AI check
- `client/`: React app. `liveConnection.js` keeps the connection, `matchState.js` updates the score and balls, `scorecardState.js` the players' figures, `useLiveMatch.js` joins them to React, `useSession.js` keeps the login, `predictionState.js` works out which over can be predicted, `chatState.js` joins chat messages, `commentaryState.js` and `useCommentary.js` find the line for each ball
- `tests/`: Vitest tests
