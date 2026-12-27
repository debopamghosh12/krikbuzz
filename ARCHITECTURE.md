# Architecture

How Krikbuzz Live is built and why. For setup and results, see the [README](README.md). For more detail on each part, see [how it works](docs/HOW-IT-WORKS.md). The API contract is in [SPEC.md](SPEC.md).

1. [The system](#the-system)
2. [The path of one ball](#the-path-of-one-ball)
3. [Reconnecting](#reconnecting)
4. [Data model](#data-model)
5. [Trade-offs](#trade-offs)

## The system

One Node process serves the page, the API and the WebSocket, and also runs the match. Postgres is the only other thing it needs.

```mermaid
flowchart TB
  subgraph Browser
    UI["React pages<br/>home, match, finished match"]
    Conn["liveConnection.js<br/>remembers the last good seq"]
    SW["Service worker<br/>last page and scores, for offline use"]
    Conn --> UI
    SW -.-> UI
  end

  subgraph Node["One Node process"]
    API["HTTP API<br/>auth, matches, history, home,<br/>predictions, chat, ask"]
    Hub["WebSocket hub<br/>last 300 balls in memory"]
    Sim["Simulator<br/>only with the advisory lock"]
    Engine["Scoring engine<br/>pure functions"]
    After["After each ball or over<br/>prediction scorer, commentator,<br/>innings summaries"]
    AIC["AI client<br/>budgets, time limits, fallback"]
  end

  DB[("Postgres")]
  Gemini["Google Gemini"]
  Groq["Groq"]

  Sim -- "1. apply the ball" --> Engine
  Sim -- "2. store it" --> DB
  Sim -- "3. announce it" --> Hub
  Sim -- "4. tell the others" --> After
  Hub == "/ws: balls, live and missed" ==> Conn
  UI <-- "/api" --> API
  API --> DB
  API -- "chat messages" --> Hub
  API -- "extra balls, admin only" --> Sim
  After --> DB
  After -- "points, commentary, summaries" --> Hub
  Hub -- "older missed balls" --> DB
  API -. "chat text, questions" .-> AIC
  After -. "facts of a ball or innings" .-> AIC
  AIC -.-> Gemini
  AIC -.-> Groq
```

| Part | Files |
|---|---|
| Start and wiring | `server/start.js`, `server/server.js`, `server/app.js` |
| Simulator | `server/simulator/simulator.js`, `play.js`, `script.js`, `fixtures.js` |
| Scoring engine | `server/engine/match.js`, `checks.js`, `views.js` |
| WebSocket | `server/ws.js` (connections), `server/hub.js` (balls and replay) |
| SQL | `server/db/` |
| Work after a ball | `server/predictions/scorer.js`, `server/commentary/commentator.js`, `server/summary/summarizer.js` |
| AI | `server/ai/client.js`, `server/ai/budget.js` |
| Browser | `client/src/liveConnection.js`, `useLiveMatch.js`, `matchState.js`, `client/public/sw.js` |

The simulator announces everything on one Node event emitter and does not know who listens.

## The path of one ball

A ball is bowled every 2.5 seconds (`BALL_INTERVAL_MS`).

1. **Make room.** 150 ms before the ball is due, the simulator emits `ball_soon`. Until the ball has been sent, API requests wait, for 1 second at most (`server/ball-first.js`). `/api/health` does not wait.
2. **Decide.** `nextDelivery` in `server/simulator/script.js` picks what happens, from the script's seed, the position in the match and the state of the match. The same input always gives the same ball.
3. **Score.** `applyBall` in `server/engine/match.js` returns the new state. It is a pure function and rejects impossible balls.
4. **Store.** `SAVE_BALL` in `server/db/store.js` is one SQL statement, so one transaction. It moves `matches.last_seq` from `n - 1` to `n` only if it still is `n - 1`, and inserts the ball only then. With a match's first ball it also adds the `match_runs` row, and with the last one the result.
5. **Announce.** Only now does the simulator emit `ball`. The hub turns the ball into JSON once and sends the same bytes to every client of the match (`server/hub.js`).
6. **Do the rest.** The simulator emits `bowled`, and `over_end` after the last ball of an over. The scorer, the commentator and the summarizer react. They use the connection pool, and the simulator does not wait for them.
7. **Receive.** `client/src/liveConnection.js` checks that the seq is the next one and hands the ball on. `matchState.js` updates the score from the ball itself, and React draws it.
8. **Follow up.** The commentary line comes as a message of its own: from the cache, or as a template that an AI line may replace later. After an over or a wicket, the page loads the full match again, 0.1 to 0.5 seconds later at random.

If storing fails, or the answer is lost, the simulator closes its connection, takes the lock again, reloads the match from the database and continues from what is really stored.

## Reconnecting

Every ball has a `seq` that goes up by exactly 1 and never starts again. The page needs to remember only the last one it has.

```mermaid
sequenceDiagram
  participant P as Page
  participant W as ws.js
  participant H as Hub
  participant D as Postgres
  participant S as Simulator

  Note over P: Socket closed, 8 s without a ball,<br/>a skipped seq, or back online
  P->>P: Forget the old socket, wait a random time<br/>(not when back online)
  P->>W: /ws?matchId=demo&since=41
  W->>D: Find the match
  D-->>W: last_seq 44, oldest_seq 1
  W->>H: join(socket, match, 41)
  H->>H: Register the client with a queue
  H-->>P: hello (last_seq 44, oldest_seq 1)
  S->>H: Ball 45, during the replay
  H->>H: Put 45 in this client's queue
  H-->>P: Missed balls 42, 43, 44
  H-->>P: The queue: 45
  H->>H: Queue empty, remove it
  S->>H: Ball 46
  H-->>P: 46, directly
```

- **Register first.** If the hub replayed first and registered afterwards, a ball bowled in between would be in neither.
- **One rule.** The hub keeps `last_sent_seq` for each client and only sends the next one. So a ball that is in both the replay and the queue is sent once. The only exception is balls that [retention](#1-keep-6-matches-not-everything) has deleted: a replay then starts at the oldest one left.
- **Where missed balls come from.** The last 300 are in memory. Older ones are read from Postgres, 100 at a time, and each batch has to leave before the next is loaded.
- **Slow clients.** A client with more than 256 KB waiting is disconnected. It comes back with its last seq and misses nothing.
- **Retries** wait a random time of up to 1 second at first, growing to at most 10 seconds, so fans do not all come back at the same moment.
- **Only balls are replayed.** After a reconnect, the page loads chat, commentary and points over HTTP.

Tested in `tests/hub-races.test.js` (a ball stored in the middle of a replay, on purpose) and `tests/hub-churn.test.js` (50 clients dropping at random).

## Data model

The tables are created by the SQL files in `server/db/migrations/`, which run at startup.

```mermaid
erDiagram
  matches ||--o{ match_runs : "is played as"
  match_runs ||--o{ balls : has
  match_runs ||--o{ innings_summaries : has
  balls ||--o| commentary : "is described by"
  matches ||--o{ predictions : "is predicted in"
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes

  matches {
    text id PK
    jsonb teams
    integer last_seq
    timestamptz created_at
  }
  match_runs {
    text match_id PK, FK
    integer run_id PK
    integer script_id
    integer start_seq
    jsonb result "null until it ends"
    jsonb teams "null: use matches.teams"
    timestamptz created_at
  }
  balls {
    text match_id PK, FK
    integer seq PK
    integer run_id FK
    integer innings
    integer over
    jsonb delivery "what happened"
    jsonb outcome "the ball as the API shows it"
    timestamptz created_at
  }
  commentary {
    text match_id PK, FK
    integer seq PK, FK
    text text
    text source "ai or template"
  }
  innings_summaries {
    text match_id PK, FK
    integer run_id PK, FK
    smallint innings PK
    jsonb summary
  }
  users {
    integer id PK
    text email UK
    text name
    text password_hash
    text role "fan or admin"
    timestamptz created_at
  }
  predictions {
    integer id PK
    text match_id FK
    integer run_id
    integer innings
    integer over
    integer user_id FK
    text bucket
    integer points "null until scored"
    integer runs "null if never bowled"
    timestamptz created_at
  }
  chat_messages {
    integer id PK
    text match_id "no foreign key"
    integer user_id FK
    text text
    timestamptz created_at
  }
  commentary_cache {
    text hash PK
    text text
    timestamptz created_at
  }
  commentary_failures {
    text hash PK
    integer attempts
  }
  schema_migrations {
    text name PK
    timestamptz applied_at
  }
```

| Table | What a row is | Rules in the database | How long it is kept |
|---|---|---|---|
| `matches` | A match page. There is one, `demo` | Primary key `id`. Its row lock keeps `seq` without gaps and locks predictions | Always |
| `match_runs` | One time the match is played. `demo` starts a new run for ever | Primary key (`match_id`, `run_id`) | Always |
| `balls` | One delivery | Primary key (`match_id`, `seq`), foreign key to its run | The current run and the 5 before it |
| `commentary` | The line for one ball | Primary key and foreign key (`match_id`, `seq`), `source` is `ai` or `template` | Deleted with its ball (`ON DELETE CASCADE`) |
| `innings_summaries` | The summary of one innings | Primary key (`match_id`, `run_id`, `innings`), foreign key to its run | Always |
| `users` | An account | `email` is unique and lowercase, `role` is `fan` or `admin` | Always |
| `predictions` | One fan's guess for one over | Unique (`match_id`, `run_id`, `innings`, `over`, `user_id`). Checks on innings, over and bucket. Partial index on rows without points | Always, or until the user is deleted |
| `chat_messages` | One allowed message | Foreign key to the user. Index on (`match_id`, `id`) | The newest 500 of a match |
| `commentary_cache` | An AI line that passed the checks, for commentary and summaries | Primary key: a hash of the facts and the prompt version | Always |
| `commentary_failures` | How often the AI's line for some facts was rejected | The same hash | Always |
| `schema_migrations` | A migration that has run | Primary key `name` | Always |

Three choices that are easy to miss:

- **A ball stores its input and its result.** The scorecard is rebuilt by replaying `delivery`. The API sends `outcome`, so a ball looks the same over HTTP and WebSocket.
- **There is no scorecard table.** It is worked out from the balls and kept in memory until the next ball, so it cannot disagree with them.
- **`chat_messages` has no foreign key to `matches`.** Checking it would lock the match row for every message, and the next ball needs that row.

## Trade-offs

### 1. Keep 6 matches, not everything

- **Chosen:** the balls of the current run and the 5 before it. Older ones are deleted in the background when a run starts.
- **Alternative:** keeping every ball.
- **Why:** the demo makes about 35,000 balls a day. They would fill a 1 GB database in time, and `since=0` would have to return them all, on 0.1 CPU.
- **Cost:** a fan who is away for more than about 50 minutes can miss older matches, though never part of the current one. Old scorecards cannot be opened.

### 2. One simulator, chosen by a Postgres lock

- **Chosen:** every server can bowl, but only the one that holds an advisory lock does. It writes on the connection that holds the lock, so losing one means losing the other.
- **Alternative:** a separate worker service, or trusting that only one server runs.
- **Why:** old and new servers overlap during a deploy. A worker would be a second thing to host.
- **Cost:** it needs a direct database connection, not a transaction pooler. Bowling shares its CPU with everything else. A waiting server passes on the other's balls by asking the database about once a second, so its own fans can get a ball just over a second late during a deploy.

### 3. No Redis

- **Chosen:** an event emitter inside the process, with Postgres as the only shared state.
- **Alternative:** Redis pub/sub between several hub servers (G1 in the assignment).
- **Why:** one small server passes the 50-client test, and a second service is one more thing to run and to fail.
- **Cost:** fans cannot be spread properly over several servers. Rate limits, the login limit and AI budgets are in memory, so each server has its own and a restart clears them. [The walkthrough](docs/WALKTHROUGH.md#3-what-breaks-first-at-100000-fans) says where this breaks and what would change.

### 4. `seq` from a locked row, not `SERIAL`

- **Chosen:** `last_seq` on the match row, moved in the same statement that inserts the ball.
- **Alternative:** a `SERIAL` or identity column.
- **Why:** a sequence leaves a gap after a rollback, and a gap looks like a missed ball to every client.
- **Cost:** only one ball of a match can be stored at a time. Predictions share that row, so each server handles one prediction at a time. Without that, overlapping predictions held up a ball by up to 0.7 seconds in a test.

### 5. Code writes the answers in "Ask the match"

- **Chosen:** the AI only turns the question into queries from a fixed list. Code reads the scorecard and fills in fixed sentences.
- **Alternative:** giving the AI the scorecard and showing what it writes.
- **Why:** a number that the AI never writes cannot be invented.
- **Cost:** it answers only what is on the list, in plain English sentences. Everything else is refused.

### 6. A template first, the AI line later

- **Chosen:** every ball gets a line written by code at once. AI lines are made in batches, checked, cached and swapped in.
- **Alternative:** waiting for the AI, or one AI call per ball.
- **Why:** the feed must not depend on another company's server, and 35,000 calls a day is far beyond a free quota.
- **Cost:** a line can change after a while. The 12 match scripts repeat, which makes the cache work, but also means the matches repeat after about two hours.

### 7. Without AI, chat stays open

- **Chosen:** if no model answers within 3 seconds, the local word list decides alone.
- **Alternative:** blocking every message until the AI is back.
- **Why:** free quotas run out, and the chat would then stop for everyone.
- **Cost:** milder or cleverly worded abuse can get through at such times.

### 8. One password hash at a time

- **Chosen:** bcrypt at cost 10, in a queue. When 100 are waiting, more get a 503.
- **Alternative:** hashing in parallel, or a weaker hash.
- **Why:** one hash takes over a second on 0.1 CPU, and that CPU also sends the balls.
- **Cost:** when 20 people sign up at once, the last one waits about 30 seconds.

### 9. Load the match again after an over

- **Chosen:** each ball carries the score. The full match is loaded again after an over, a wicket or a new innings.
- **Alternative:** sending the whole scorecard with every ball.
- **Why:** balls stay small, and the page can repair itself from one request.
- **Cost:** many fans ask within the same half second. By our numbers this is the first thing to break with a large crowd.

### 10. Free hosting

- **Chosen:** one free Render server (0.1 CPU, 512 MB) and its free Postgres (0.1 CPU, 256 MB, 1 GB of storage).
- **Alternative:** building for a bigger, paid server.
- **Why:** it costs nothing and is enough for the test with 50 clients.
- **What it forced:** at most 5 database connections, one trip to the database per ball, no WebSocket compression, assets compressed when building, limited V8 helper threads (`Dockerfile`), and API requests that wait for the ball.
- **Cost:** little room to spare. With 200 clients, the slowest ball took 1.35 seconds. A restart without a second server stops the match for about 12 seconds. If the host puts the server to sleep, the match stops too, because both are one process.
