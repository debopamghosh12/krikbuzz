# Krikbuzz Live

A real-time cricket match centre. See [SPEC.md](SPEC.md) for the API contract.

Built so far: health check, WebSocket handshake, migration runner and a status page.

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

## Folders

- `server/`: Express app, WebSocket endpoint, config and start script
- `server/db/`: migration runner and SQL migrations
- `server/engine/`: scoring engine (Checkpoint 2)
- `server/simulator/`: ball simulator (Checkpoint 3)
- `client/`: React app
- `tests/`: Vitest tests
