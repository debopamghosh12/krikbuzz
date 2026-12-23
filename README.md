# Krikbuzz Live

A real-time cricket match centre. See [SPEC.md](SPEC.md) for the API contract.

Built so far: health check, WebSocket handshake, migration runner, status page and the scoring engine.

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

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATABASE_URL` | none | Postgres connection string. Without it, migrations are skipped |
| `WS_PING_INTERVAL_MS` | `30000` | How often WebSocket clients are pinged |

## Deploy

Any host that runs a Dockerfile and supports WebSockets will work.

1. Create a Postgres database on the host and copy its connection string.
2. Create a web service from this repository, using the `Dockerfile`.
3. Set `DATABASE_URL`. Add `?sslmode=require` if the provider needs TLS. Most hosts set `PORT` themselves.
4. Set the health check path to `/api/health`.
5. Open the site. Both rows should read `ok` and `connected`.

The container runs migrations and then starts the server. Use a plan that does not sleep when idle, because the demo match must always be live.

To try the image locally:

```sh
docker build -t krikbuzz-live .
docker run --rm -p 3000:3000 krikbuzz-live
```

## Scoring rules

T20: 20 overs, 10 wickets, two innings. The first team listed bats first, and each team's first two players open.

Not modelled:

- Free hits: the ball after a no-ball is an ordinary ball.
- Super overs: a tie is a final result.
- Retired batters, substitutes, penalty runs, and a bowler replaced during an over.
- Fours that were all run: 4 off the bat always counts as a four, and 6 as a six.

## Folders

- `server/`: Express app, WebSocket endpoint, config and start script
- `server/db/`: migration runner and SQL migrations
- `server/engine/`: scoring engine. `match.js` applies balls, `checks.js` rejects impossible ones, `views.js` builds the JSON shapes
- `server/simulator/`: ball simulator (Checkpoint 3)
- `client/`: React app
- `tests/`: Vitest tests
