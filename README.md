# Krikbuzz Live

A real-time cricket match centre. See [SPEC.md](SPEC.md) for the API contract.

Built so far: an always-live demo match (scoring engine, simulator, storage), the match API, live balls over WebSocket with replay, sign up and log in with roles, predictions with a live leaderboard, and a simple scoreboard.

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

`--predict` signs every client up first, then makes each one predict every next over and read its points after it, as the page does. Those users and predictions stay in the database too, and show on the leaderboard, so use it only on a test database.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATABASE_URL` | required | Postgres connection string |
| `JWT_SECRET` | required | Signs login tokens. At least 32 random characters. Changing it logs everyone out |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | The admin account, created or updated at startup |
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

- Every 2.5 seconds the simulator picks a delivery from the current script, applies it with the scoring engine and stores it in one transaction. There are 12 scripts, played in rotation.
- `seq` goes up by exactly 1 per ball and never resets. The transaction locks the match row and checks `last_seq`, so there are no gaps or duplicates.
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

### Retention

The demo produces about 35,000 balls a day. Sending them all for `since=0` would freeze a small server, and they would slowly fill the database. So only the current run and the 5 before it keep their balls, roughly 1,500 in all. Older balls are deleted in the background when a new run starts. The `match_runs` row of every run, with its script and result, is kept.

`GET /api/matches/:id` returns `oldest_seq`, the first ball still available. Someone who has been away for more than about 50 minutes can miss older runs, but never any of the current match.

### Auth

- Passwords are hashed with bcrypt at cost 10. On a 0.1 CPU server one hash takes over a second and shares the CPU with the live balls, so only one runs at a time. When many people sign up at once they wait in a queue, and the balls keep coming.
- A token only says who the user is. The role is read from the database on every request, so a role change counts at once.
- An unknown email is compared with a dummy hash, so its answer is the same as for a wrong password and takes as long.

### Predictions

- **Locking.** The lock check and the insert are one transaction that holds the match row `FOR SHARE`. Storing a ball takes the same row `FOR UPDATE`. So a prediction is either committed before the over's first ball, or it waits for that ball, sees it and is refused.
- **One at a time.** Overlapping shared locks could keep a ball waiting, so each server handles one prediction at a time.
- **No double predictions.** A unique constraint on match, run, innings, over and user decides, also when requests arrive together.
- **Scoring.** The server with the simulator lock scores after the ball that ends an over is stored, and the simulator does not wait for it. Each pass scores every unscored prediction whose over is finished. So anything left by a crash is picked up when a simulator takes the lock, and anything left by a database error after the next over.
- Then `over_result` goes to everyone watching, with the top 10 of this match.

## Scoring rules

T20: 20 overs, 10 wickets, two innings. The first team listed bats first, and each team's first two players open.

Not modelled:

- Free hits: the ball after a no-ball is an ordinary ball.
- Super overs: a tie is a final result.
- Retired batters, substitutes, penalty runs, and a bowler replaced during an over.
- Fours that were all run: 4 off the bat always counts as a four, and 6 as a six.

## Folders

- `server/`: Express app, WebSocket endpoint, config and start script
- `server/routes/`: match, auth and prediction API
- `server/db/`: migration runner, SQL migrations, connection pool, and the queries: `store.js` for matches, `users.js`, `predictions.js`
- `server/engine/`: scoring engine. `match.js` applies balls, `checks.js` rejects impossible ones, `views.js` builds the JSON shapes
- `server/simulator/`: `script.js` decides each ball, `play.js` applies and stores it, `simulator.js` runs the clock and holds the lock
- `server/auth/`: password hashing, tokens, middleware, login limit and admin setup
- `server/predictions/`: `rules.js` holds buckets and points, `scorer.js` scores finished overs and announces them
- `server/queue.js`: runs jobs one at a time, for password hashes and predictions
- `server/ws.js`, `server/hub.js`: WebSocket connections, and live balls and replay
- `scripts/`: load test
- `client/`: React app. `liveConnection.js` keeps the connection, `matchState.js` updates the score and balls, `useLiveMatch.js` joins them to React, `useSession.js` keeps the login, `predictionState.js` works out which over can be predicted
- `tests/`: Vitest tests
