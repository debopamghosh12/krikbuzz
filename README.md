# Krikbuzz Live

A real-time cricket match centre: a demo match that never stops, with six fictional teams taking turns. The score reaches every fan within a second. A fan who loses the network gets every missed ball. Around it are over-by-over predictions, moderated chat, AI commentary and "Ask the match".

**Live:** <https://krikbuzz-7g7p.onrender.com> · [Architecture](ARCHITECTURE.md) · [Setup](#setup) · [Test logins](#test-logins) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log)

<img src="docs/screenshots/phone-light-home.png" width="200" alt="Phone, light theme: the home page with the live match and recent results"> <img src="docs/screenshots/phone-light-six.png" width="200" alt="Phone, light theme: a six on the scoreboard"> <img src="docs/screenshots/phone-light-predict.png" width="200" alt="Phone: predicting the next over"> <img src="docs/screenshots/phone-dark-scorecard.png" width="200" alt="Phone, dark theme: the run charts above the scorecard"> <img src="docs/screenshots/phone-voice.png" width="200" alt="Phone: a spoken question and its answer">

<img src="docs/screenshots/desktop-dark-home.png" width="820" alt="Desktop, dark theme: the home page with results, coming matches and match reports">

<img src="docs/screenshots/desktop-light-predict.png" width="820" alt="Desktop: the live feed, the run charts and predictions">

## Try it in 5 minutes

1. Open the site: the live match, recent results, coming matches and match reports. Select the live match. A ball is bowled every 2.5 seconds, each with a line of commentary.
2. Turn off the network for 20 seconds, then on again. The missed balls appear, in order.
3. Sign up, open **Predict** and pick a bucket for the next over. The points come when that over ends.
4. In **Ask**, press *Speak* or type "who is the top scorer?". Then try "who will win?", which it refuses.
5. Install the site as an app, go offline and open it again: the last scores are still there.

## Feature status

| | Feature | Status | Where |
|---|---|---|---|
| **M1** | Sign up, log in, fan and admin roles checked on the server | Done | `server/auth/` |
| **M2** | Every ball stored with a sequence number, scoreboard correct to the ball | Done | `server/engine/`, `server/simulator/` |
| **M3** | WebSocket feed to every fan, replay of missed balls after a reconnect | Done | `server/hub.js`, `client/src/liveConnection.js` |
| **M4** | Predictions that lock with the over's first ball, points 10 / 3 / 0, live leaderboard | Done | `server/predictions/` |
| **M5** | Live chat, 5 messages per 10 seconds, abuse blocked with a 422 | Done | `server/chat/` |
| **M6** | A line of commentary for every ball, and "Ask the match" | Done | `server/commentary/`, `server/ask/` |
| **M7** | Mobile-first page in the batting team's colours, run charts, light and dark, keyboard and screen-reader support | Done, tested in Chrome only | `client/src/` |
| **G1** | Two instances with Redis pub/sub | **Not built** | [Why](ARCHITECTURE.md#3-no-redis) |
| **G2** | Innings summary with 3 highlights | Done | `server/summary/` |
| **Bonus** | Voice "Ask the match" in English or Hindi | Done, tried on the live site | `client/src/voice.js`, `server/ask/hindi.js` |
| **Bonus** | Installable app with the last scorecard offline | Done | `client/public/sw.js` |
| **Bonus** | Push notifications for wickets | **Not built** | |
| **Extra** | Home page with results, coming matches and match reports, which are written by code and not by AI | Done | `client/src/HomePage.jsx`, `server/home.js`, `server/reports/` |
| **Extra** | The last 5 finished matches with their full scorecards | Done | `server/match-history.js`, `client/src/RecentMatches.jsx` |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Page["React page"]
    SW["Service worker<br/>last page and scorecard"]
  end
  subgraph Server["One Node process"]
    Sim["Simulator<br/>holds the Postgres lock"] --> Engine["Scoring engine<br/>pure functions"]
    Hub["WebSocket hub<br/>last 300 balls in memory"]
    API["HTTP API<br/>auth, matches, predict, chat, ask"]
    Words["Scorer, commentator,<br/>innings summaries"]
  end
  DB[("Postgres")]
  AI["Gemini, Groq<br/>optional"]
  Sim -- "first: store the ball" --> DB
  Sim -- "then: announce it" --> Hub
  Sim -- "over or ball done" --> Words
  Hub == "balls, live and missed" ==> Page
  Words -- "results and text" --> Hub
  Words --> DB
  Page --- SW
  Page <-- "HTTP" --> API
  API --> DB
  API -- "chat and results" --> Hub
  API -. "chat text, questions" .-> AI
  Words -. "facts of a ball or innings" .-> AI
```

A ball is stored first and announced second. Everything else, and above all AI, happens after that and can fail without touching the feed.

[ARCHITECTURE.md](ARCHITECTURE.md) has the path of one ball, the reconnect sequence, the data model and the trade-offs.

## Where AI is used

| Part | What the AI does | What code does | Without AI |
|---|---|---|---|
| Commentary | Words one line from the facts of one ball | Checks every number, name and result in the line | A template line, written by code |
| Innings summary | Words four facts | Picks the facts, checks each line, adds who won | Template lines |
| Ask the match | Turns the question into queries from a fixed list | Reads the scorecard and writes the answer | Keywords recognise the common questions, others get "busy" |
| Chat moderation | Judges a message in its context | Blocks clear abuse from a word list first | Only the word list. Milder abuse can get through |

- **AI is not used for** the balls, the score, predictions, points or the leaderboard. The simulator and the engine are plain code, and the AI never sees the scorecard.
- **Not every line is written by AI.** A ball gets its template at once. An AI line replaces it a little later if it passes the checks. The 12 match scripts repeat, so most lines come from the cache after about two hours.
- "Without AI" means no key, no quota, an error or a slow answer. The app then runs fully, and no ball is delayed.
- **Privacy:** the text of chat messages and questions is sent to Google Gemini, or Groq as the fallback, without names, emails or ids. On Gemini's free tier, Google may use it to improve its products.

## Setup

Needs Node 20.19+ and Docker (for Postgres only).

```sh
npm install
cp .env.example .env    # works unchanged on your own computer
npm run db:up      # Postgres on localhost:15432
npm run build      # build the client
npm start          # migrations, then the server on http://localhost:3000
```

[`.env.example`](.env.example) lists the settings with comments. Its values work with the local Postgres, and the AI keys are optional. Before you deploy, use your own `JWT_SECRET` and admin password, and never commit `.env`.

For client work with hot reload, run `npm run dev:server` and `npm run dev:client` in two terminals.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATABASE_URL` | required | Postgres connection string |
| `JWT_SECRET` | required | Signs login tokens. At least 32 random characters. Changing it logs everyone out |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | The admin account, created or updated at startup |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | none | Optional AI keys. See [Where AI is used](#where-ai-is-used) |
| `BALL_INTERVAL_MS` | `2500` | Time between simulated balls |
| `TEAM_VARIETY` | `on` | `on`: every match has its own fixture. `off`: new matches use the original two teams. See [Going back to an older version](#going-back-to-an-older-version) |
| `WS_PING_INTERVAL_MS` | `30000` | How often WebSocket clients are pinged |

## Test logins

Public demo accounts for the live site. Please do not put anything private in them.

| Role | Email | Password | What it can do |
|---|---|---|---|
| Fan | `<FAN_EMAIL>` | `<FAN_PASSWORD>` | Predict, chat, and appear on the leaderboard |
| Admin | `<ADMIN_EMAIL>` | `<ADMIN_PASSWORD>` | The same, plus `/simulate` |

- You can also **sign up** with any email address. No email is sent.
- **The admin role can only use one extra endpoint**, `POST /api/matches/demo/simulate`, which bowls 1 to 6 extra balls. It cannot see or change other users. There is no button for it:

  ```sh
  curl -X POST https://krikbuzz-7g7p.onrender.com/api/matches/demo/simulate \
    -H "Authorization: Bearer <token from POST /api/auth/login>" \
    -H "Content-Type: application/json" -d '{"balls":1}'
  ```

## Test it

```sh
npm test                                              # all tests, on real Postgres
npm run contract -- --url http://localhost:3000       # Part A of SPEC.md, from the outside
npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 120 --churn 10
npm run ai:check                                      # real AI calls, needs keys
```

- **Tests** create and drop their own databases and use a fake AI server. Set `TEST_DATABASE_URL` to use another Postgres.
- **Contract tests** print one line per check. To test the live site, use `--url https://krikbuzz-7g7p.onrender.com`. They create 3 users named "Contract Test" and one chat message, which stay. Set `CONTRACT_ADMIN_EMAIL` and `CONTRACT_ADMIN_PASSWORD` to check `/simulate` as an admin too. Run them once a minute at most.
- GitHub Actions runs the tests, the build and the contract tests on every push, without AI keys. A second workflow, "Live load test", is started by hand and runs the load test against the live site from GitHub's network.

<details><summary>More about the load test</summary>

```sh
npm run loadtest -- --url http://localhost:3000 --clients 50 --seconds 120 --churn 10
```

Connects all the clients first, then makes `--churn` of them drop without warning and reconnect, and compares what each one received with `GET /balls`. It passes only if deliveries equal balls x clients, no ball is missing, repeated, changed or out of order, every live ball arrives within 1 second, and nobody is disconnected unexpectedly. Every failed or lost connection is printed with its time (UTC) and its reason, an HTTP status or an error code. A failed one also shows the last stage it reached: DNS, TCP, TLS, waiting for the WebSocket reply, or waiting for `hello`. `--runs 5` repeats the test and ends with one summary line per run.

`--signups 20` also makes 20 new users sign up at once half-way. They stay in the database.

`--predict` signs every client up first, then makes each one predict every next over and read its points after it, as the page does. `--chat` makes each client send a chat message every 10 seconds, and `--ask` a question. `--every 30` changes the 10 seconds. Those users, predictions and messages stay in the database too, and show on the page, so use it only on a test database.

To test a server in Docker Desktop, run the load test in a container too. Docker's clock can drift from the computer's by half a second within a minute, which shows up as false latency.

</details>

## Load test results

### Live site

<https://krikbuzz-7g7p.onrender.com> on 26 December 2026, with 50 clients, 10 of them dropping and reconnecting, for 120 seconds, 3 runs:

| | All 3 runs |
|---|---|
| Ball deliveries | 7250 of 7250 |
| Missing, repeated, out of order | 0 |
| Latency p50 / p99 | 39 to 40 ms / 46 to 123 ms |
| Slowest ball | 296 ms |
| Within 1 second | 100% |

**The script marked run 3 as FAIL.** Two reconnect attempts failed in that run, and it allows none. Both clients got in on a retry and still received every ball.

The contract tests pass 28 of 28 on the live site, with the admin check skipped.

### Docker image

The image limited to 0.1 CPU and 512 MB, like a small free server. Postgres and the clients ran on the same computer without a limit, so a real host will be slower. Measured on 26 December 2026:

| 50 clients, 10 of them dropping and reconnecting | Innings 1 ends during the test | The match ends during the test | With chat and questions from every client |
|---|---|---|---|
| Ball deliveries | 1800 of 1800 | 1450 of 1450 | 1500 of 1500 |
| Missing, repeated, out of order | 0 | 0 | 0 |
| Latency p50 / p99 | 5 / 9 ms | 10 / 101 ms | 5 / 12 ms |
| Slowest ball | 13 ms | 102 ms | 13 ms |
| Within 1 second | 100% | 100% | 100% |

The middle column is the newest: there the next match starts with two other teams, and no AI was used. A simulated AI answered in the other two. The contract tests pass 29 of 29 on the same limited image.

Earlier and harder runs did not all pass: 200 clients had balls up to 1.35 s late, and one run with far more chat and questions than normal had a ball at 1.14 s. No ball was ever lost.

Lighthouse on a phone, run locally: performance 98 to 99, accessibility 100, best practices 100.

## Known limits

- **The free database expires around 22 January 2027.** It must be upgraded or replaced before then to keep the site up until 31 January.
- **One small server.** One process sends every ball. Numbers for growing are in [the walkthrough](docs/WALKTHROUGH.md).
- **A restart** pauses the match until the server is up again, about 12 seconds at 0.1 CPU. No ball is lost or repeated.
- **Password hashing** takes over a second at 0.1 CPU and runs one at a time, so 20 people signing up at once wait up to 30 seconds. The balls do not wait.
- **Older balls are deleted.** The current match and the 5 before it are kept.
- **Commentary checks** catch wrong numbers, names and results. A small invented detail, such as "with ease", can slip through.
- **Voice** depends on the browser. The development checks used simulated speech, and I tried it on the live site. Firefox has no speech recognition. Answers are in English.
- **Tested in Chrome only**, not in Safari or Firefox.

## Design decisions

- **Postgres does the hard parts:** gapless `seq`, one simulator, no double predictions and no prediction after the first ball are all enforced with row locks, an advisory lock and a unique constraint. No Redis or queue to run.
- **Replay before live:** a reconnecting client is registered first, so no ball can fall between replay and live.
- **The engine is pure.** The same functions bowl the match, rebuild it after a restart and make the scorecard.
- **AI only words or classifies**, and code checks it. That is why no number can be invented.
- **The ball comes first:** other requests wait for a moment while a ball is due.
- **Few packages:** Express, ws, pg, bcrypt and jsonwebtoken on the server, React on the client.

More in the [architecture](ARCHITECTURE.md#trade-offs), [how it works](docs/HOW-IT-WORKS.md), the [walkthrough](docs/WALKTHROUGH.md) and the API contract in [SPEC.md](SPEC.md).

## Deploy

Any host that runs a Dockerfile and supports WebSockets will work.

1. Create a Postgres database on the host and copy its connection string.
2. Create a web service from this repository, using the `Dockerfile`.
3. Set `DATABASE_URL`. Use a direct connection, not a transaction pooler such as PgBouncer, because the simulator holds a session lock. Add `?sslmode=require` if the provider needs TLS. Most hosts set `PORT` themselves.
4. Set `JWT_SECRET` to a random text of at least 32 characters. The server does not start without it. For an admin account, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` too.
5. Set the health check path to `/api/health`.
6. Open the site. The status should turn to `Live` within a few seconds, and the score should change with every ball.

The container runs migrations and then starts the server. Use a plan that does not sleep when idle, because the demo match must always be live.

### Going back to an older version

Versions from before the six teams know only Kolkata Comets and Mumbai Mariners. They cannot continue a match with other teams: they would stop bowling and answer with errors. So go back in this order:

1. Set `TEAM_VARIETY=off` and restart. The match in progress still finishes with its own teams.
2. Wait until the page shows Kolkata Comets v Mumbai Mariners, at most about 11 minutes. From then on, every match does.
3. Deploy the older version. The new database column can stay.

### Try the image locally

```sh
docker build -t krikbuzz-live .
docker run --rm -p 3000:3000 --network krikbuzz_default \
  -e JWT_SECRET=local-development-only-change-this-secret \
  -e DATABASE_URL=postgres://krikbuzz:krikbuzz@postgres:5432/krikbuzz krikbuzz-live
```

## AI usage log

**Almost all of this project was made by AI**, including most of the prompts. Two AIs worked on it, and I passed the results between them:

- **Claude (chat)** wrote nearly all of the prompts I gave to Claude Code, and Part B of [SPEC.md](SPEC.md). It planned the phases, reviewed the results and helped test the live site. Many of the problems below were spotted by it, not by me.
- **Claude Code** (Claude Opus 5.6) wrote nearly all the code, tests and documentation from those prompts, including this log. It also added to Part B as features were built, and ran the tests, load tests and browser checks it reports.
- **I** asked for the varied teams, the redesign, the match history and the home page. I chose the hosting, ran and deployed every version, passed results between the two AIs, approved each step, and tested sign-up, predictions and voice on the live site.

The AIs also proposed most of the [trade-offs](ARCHITECTURE.md#trade-offs) in the architecture.

**About the commits:** the first commit messages had Claude co-author lines. I had them removed by rewriting the history, and Claude Code was told not to add them again. So the git log names only me and does not show how much AI wrote. This log does.

### By phase

Taken from the git history, the prompts and the reports of the time. All dates are December 2026. "Found during review" means that the history does not show who spotted it. Problems without a name were found by Claude Code in its own tests and checks.

| Phase | What was asked | What the AI produced | Problems found and fixed |
|---|---|---|---|
| **1. Foundation** (23–24) | Server skeleton, a pure scoring engine, a simulator that never stops, storage without gaps | Migrations, engine, 12 match scripts, simulator with a lock and recovery, match API, first page | The AI stopped at the start because `SPEC.md` was missing. Two of its own tests were wrong, not the code: one expected the wrong not-out batter, one stored an illegal ball. Claude (chat) saw the risk that the last ball of an innings could get the score of the next one, before the simulator was built |
| **2. Real time** (24) | Every ball to 50 clients within 1 second, replay without a race, a load test, a page that reconnects | WebSocket hub, `scripts/loadtest.js`, `liveConnection.js` | Two early load tests failed with a ball 1.7 to 2.3 s late; limiting V8's helper threads helped (`11fe6e4`). Claude (chat) spotted that the load test's totals did not add up, and it was made stricter (`89305d2`). It also spotted that Render closed refused WebSockets about 20 s late, so the server now cuts them off after 2 s and the page does not wait for the close. A new match briefly showed the old team |
| **3. Accounts and predictions** (25–26) | Auth, roles, predictions that lock, a leaderboard | Auth, `/simulate`, predictions, scoring, leaderboard | Claude (chat) spotted that the login limit could block many correct logins at once (`c385c51`). Overlapping predictions held up a ball by up to 0.7 s, so they now go one at a time |
| **4. Chat and AI** (26) | Moderated chat, commentary, "Ask the match", all safe without AI | Word filter, AI client with budgets and fallback, commentary with checks, Ask | The first AI request froze the small server for 1.9 s, so it now happens at startup. Claude (chat) spotted that the first moderation model was unsuitable, and it was replaced (`7143de2`). Real calls then showed that the new one was often slow, so the time limits and fallbacks changed (`6c3ebe9`). A ball was late under heavy load, so storing one became a single database trip (`c7a26f6`) and other requests wait for it (`61ae8bd`). An AI line said "bowled for 0" about a batter who had already hit a six; the checks now reject that (`8c0737d`) |
| **5. Quality and bonus** (26) | Mobile design, voice, offline, innings summary, contract tests, CI, docs | All of these | Claude (chat) spotted that retrying rejected commentary could use up the daily quota, so it is now limited (`fd1f87b`). `Retry-After` could be too short (`5358c9c`). Timing tests failed now and then and now run alone (`845079d`) |
| **6. Six teams** (26) | My idea: varied teams, with a different fixture for each match | Teams, fixtures, a safe way back to older code | "Jaipur Jaguars", a name suggested in the prompt, belongs to a real team, so it became Jackals. The contract script could miss a chat message (`98a2bca`) |
| **7. Live site** (26) | Find out why 1 or 2 of 50 first connections timed out from my home network | Better error output, a load test that runs from GitHub | Found during review: the load test could open two connections for one client (`a390af5`). **The cause of the timeouts was not found.** The GitHub run passed |
| **8. Redesign** (26) | My idea: a new look. The prompt asked for the batting team's colours, big moments and charts | A new page in two steps, the first approved before the second | Claude (chat) found visual flaws in the first step, such as an empty "Target" and chat that needed scrolling on phones. Later checks found long names cut off and "WICKET" covering the commentary (`7ab825e`, `f845ca7`). A prediction result did not say which innings it was from (`237593a`) |
| **9. History and home page** (26) | My ideas: match history and a home page. The prompt added match reports written by code | History API, home page, addresses for every page | A new result moved the cards that someone was reading (`9028ffc`). Claude (chat) spotted a stray focus box and a team highlight that was hard to see in dark mode (`486adb6`, `2ab3685`) |

### AI inside the app

The running app uses **Google Gemini** and **Groq**, not Claude:

| Job | Model | If it fails |
|---|---|---|
| Commentary and innings summaries | `gemini-3.5-flash-lite` | Lines written by code |
| Chat moderation, understanding questions | `gemini-3.1-flash-lite`, then `openai/gpt-oss-20b` and `openai/gpt-oss-120b` on Groq | The word list for chat, keywords for questions |

What it may and may not do is in [Where AI is used](#where-ai-is-used).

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
- `server/db/`: migration runner, SQL migrations, connection pool, and the queries: `store.js` for matches, `users.js`, `predictions.js`, `chat.js`, `commentary.js`, `summaries.js`
- `server/engine/`: scoring engine. `match.js` applies balls, `checks.js` rejects impossible ones, `views.js` builds the JSON shapes
- `server/simulator/`: `fixtures.js` has the teams and who plays whom, `script.js` decides each ball, `play.js` applies and stores it, `simulator.js` runs the clock and holds the lock
- `server/auth/`: password hashing, tokens, middleware, login limit and admin setup
- `server/predictions/`: `rules.js` holds buckets and points, `scorer.js` scores finished overs and announces them
- `server/chat/`: word list, local filter and moderation
- `server/commentary/`: `facts.js` has a ball's facts and the template lines, `ai-lines.js` the prompt, `check.js` accepts or rejects AI lines, `commentator.js` runs it all
- `server/summary/`: `facts.js` picks what a summary says, `ai-summary.js` has the prompt, `check.js` accepts or rejects AI lines, `summarizer.js` runs it
- `server/ask/`: `understand.js` turns a question into queries with AI, `keywords.js` without, `queries.js` answers them, `players.js` finds the player that is meant, `hindi.js` reads Hindi letters
- `server/ball-first.js`: makes other work wait while a ball is due
- `server/match-detail.js`: reads the scorecard, for the match and ask routes
- `server/numbers.js`: turns number words into digits
- `server/ai/`: `client.js` calls the AI models, `budget.js` keeps to their limits
- `server/rate-limit.js`: limits actions per user or address
- `server/queue.js`: runs jobs one at a time, for password hashes and predictions
- `server/ws.js`, `server/hub.js`: WebSocket connections, and live balls and replay
- `scripts/`: contract tests, load test and AI check
- `.github/workflows/`: tests on every push
- `client/`: React app. `liveConnection.js` keeps the connection, `matchState.js` updates the score and balls, `scorecardState.js` the players' figures, `useLiveMatch.js` joins them to React, `useSession.js` keeps the login, `predictionState.js` works out which over can be predicted, `chatState.js` joins chat messages, `commentaryState.js` and `useCommentary.js` find the line for each ball, `summaryState.js` and `useSummaries.js` keep the innings summaries, `voice.js` listens and speaks. `public/sw.js` makes it work offline
- `tests/`: Vitest tests
