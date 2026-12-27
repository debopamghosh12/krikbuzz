# How it works

The details behind the [README](../README.md). For diagrams, the data model and trade-offs, see the [architecture](../ARCHITECTURE.md). For questions and answers, see the [walkthrough](WALKTHROUGH.md).

## The live match

- Every 2.5 seconds the simulator picks a delivery from the current script, applies it with the scoring engine and stores it. There are 12 scripts, played in rotation.
- `seq` goes up by exactly 1 per ball and never resets. A ball is stored by one SQL statement that moves `last_seq` only if it is still the value we expect, which also locks the match row, and inserts the ball only then. So there are no gaps or duplicates. One statement is one transaction and one trip to the database, which keeps a ball fast on a busy server.
- One simulator runs across all instances. It holds a Postgres advisory lock on its own connection and writes balls on that same connection. If the connection drops, the lock and the ability to write go together, and any instance can take over.
- After a restart or an error, it replays the stored balls and carries on with the next one. Missed ticks are not made up.

## Teams and fixtures

Each of the 12 scripts has its own fixture among six fictional teams (`server/simulator/fixtures.js`). A script decides what happens from its seed and the position in the match, never from the names, so changing the teams did not change any score.

A run stores a copy of its two teams with its first ball, in `match_runs.teams`. Everything that needs names reads them from the run: the replay after a restart, the API, commentary, summaries and Ask. Work that is done a little later, such as a summary, asks for the teams of its own run, because the next match may have begun. A run without a copy uses the original teams in `matches.teams`. That covers runs from before the column existed, and a run that the old server starts during a deploy.

On the page, a ball of the next match has to wait: it does not say who is playing. The finished match stays, with its result, until the new match's detail is here. Then teams, players, score and balls change in one step (`client/src/matchState.js`). If that request fails, the next ball asks again.

## How a reconnecting fan gets missed balls

`server/hub.js` sends each new ball to everyone watching. For a client that connects with `since=<its last seq>`:

1. The hub registers it first and starts queueing live balls for it. If it replayed first and registered afterwards, a ball bowled in between would be lost.
2. It sends `hello`.
3. It sends every ball after `since`, from memory (the last 300 balls) or from the database.
4. It sends the queue, skipping any ball the replay already included. From then on balls go straight through.

The hub remembers the last seq it sent to each client and only ever sends the next one. If a live ball arrives with a gap before it, the missing balls are fetched first. That covers a deploy, when the old server is still bowling and the new one already has clients: the new server also announces the balls the old one stores, about once a second.

On the client, `client/src/liveConnection.js` remembers the seq of the last good ball. If the connection closes, nothing arrives for 8 seconds, or a seq is skipped, it drops the socket and connects again with `since=<that seq>`.

## The page

- `App.jsx` shows the page that belongs to the address. `router.jsx` does this with the browser's History API: links change the address without loading the site again, and back and forward work. `pages.js` lists the addresses, and `server/client-files.js` sends the same HTML file for all of them.
- The code of the match page (`MatchPage.jsx`) is a file of its own. The home page loads it in advance when it has nothing else to do. The build names such files in the HTML, so the service worker saves them for offline use.
- The home page gets everything from `GET /api/home` (`server/home.js`), then follows the live match with the same connection code as the match page. Leaving a page closes its WebSocket.
- Match reports (`server/reports/`) are written by code. `facts.js` takes the facts from the scorecard and the balls, and `report.js` picks sentences by the kind of match.
- The page wears the colours of the team that is batting, and at the end of the winner. `teams.js` holds each team's colours and badge as CSS variables, and a test checks that every text on them has a contrast of at least 4.5:1. Everything else is neutral.
- The scoreboard has rows with fixed heights, so nothing moves when a ball arrives. When it scrolls away, a slim bar with the score lies over the top of the page.
- On phones and tablets, tabs are at the bottom and the full scoreboard belongs to Live. The other sections lie over it, below the slim bar, and scroll by themselves, so every tab stays where it was. From 1024 px, the live feed stays on the left and the other sections open beside it. From 1280 px, the charts stand in between.
- A four, six or wicket takes over the scoreboard for 1.2 seconds (`BigMoment.jsx`), on phones in another tab only the slim bar. `freshness.js` tells a live ball from a replayed one, so nothing plays for the balls missed while away.
- The two charts are plain SVG (`Charts.jsx`). `useRunBalls.js` loads the balls of the match once, when a chart is first on the screen, and then adds the live balls. Only the innings being played is in colour. The other one is grey and an outline or dashed, because some teams' colours look alike to many people. Screen readers get the numbers as text.
- Each ball carries the score but not the batters' and bowler's figures. `scorecardState.js` works those out between two requests for the match, and a test compares it with the real engine for every ball of all 12 scripts.
- Screen readers hear wickets, over results and connection changes, not every ball. Light and dark follow the system, and animations stop with "reduce motion".
- The build compresses the assets once, and `server/client-files.js` sends them that way: 88 KB of JavaScript and CSS for all pages instead of 322 KB, at no CPU cost.
- Scores and headings use the font Big Shoulders Display (Open Font License), a 13 KB file. Other text uses the font of the device.

## Retention

The demo produces about 35,000 balls a day. Sending them all for `since=0` would freeze a small server, and they would slowly fill the database. So only the current run and the 5 before it keep their balls, roughly 1,500 in all. Older balls are deleted in the background when a new run starts. The `match_runs` row of every run, with its script and result, is kept.

`GET /api/matches/:id` returns `oldest_seq`, the first ball still available. Someone who has been away for more than about 50 minutes can miss older runs, but never any of the current match.

## Auth

- Passwords are hashed with bcrypt at cost 10. On a 0.1 CPU server one hash takes over a second and shares the CPU with the live balls, so only one runs at a time. When many people sign up at once they wait in a queue, and the balls keep coming.
- A token only says who the user is. The role is read from the database on every request, so a role change counts at once.
- An unknown email is compared with a dummy hash, so its answer is the same as for a wrong password and takes as long.

## Predictions

- **Locking.** The lock check and the insert are one transaction that holds the match row `FOR SHARE`. Storing a ball updates the same row, which has to wait for that. So a prediction is either committed before the over's first ball, or it waits for that ball, sees it and is refused.
- **One at a time.** Overlapping shared locks could keep a ball waiting, so each server handles one prediction at a time.
- **No double predictions.** A unique constraint on match, run, innings, over and user decides, also when requests arrive together.
- **Scoring.** The server with the simulator lock scores after the ball that ends an over is stored, and the simulator does not wait for it. Each pass scores every unscored prediction whose over is finished. So anything left by a crash is picked up when a simulator takes the lock, and anything left by a database error after the next over.
- Then `over_result` goes to everyone watching, with the top 10 of this match.

## Fan chat

A message goes through these steps, and nothing is stored or shown before the last one:

1. **Rate limit:** 5 messages per user in any 10 seconds. It is counted before anything slow happens, so parallel requests cannot get past it.
2. **Local filter** (`server/chat/filter.js`): blocks clear abuse from a word list. It sees through capitals, repeated letters, spacing, punctuation and swaps such as `@` for `a`. It compares whole words, so an innocent word that contains a bad one is fine.
3. **AI moderation:** judges what depends on context. The message is sent as data, apart from the instructions. An answer that is not exactly the expected shape is ignored, so a message cannot talk the AI into anything else. It could still fool the AI into allowing it, but the local filter has already run by then.
4. If the AI does not answer within 3 seconds, the local filter's decision stands. Milder or cleverly worded abuse can then get through.

## Commentary

Every ball gets one line, and no ball ever waits for it (`server/commentary/`):

1. When a ball is stored and sent, the simulator says so and carries on. The commentator works on its own, on the connection pool.
2. If the same facts were described before, the AI line comes from the cache. The 12 scripts repeat, so after about 2 hours of play nearly every line does.
3. Otherwise a template line goes out at once, and the ball waits in a queue with the names of its match's players. Up to 16 balls go to the AI in one call, at most every 40 seconds, and only when 8 are waiting or the oldest has waited 2 minutes. Good lines are kept and replace their templates. Facts whose line was rejected 3 times keep their template for good, so they stop using the quota.

`check.js` decides whether an AI line is good. It knows the facts and rejects what it cannot match with them: a number, a name, "four" on a dot ball, the wrong kind of wicket. It cannot recognise every invented detail, such as where the ball went. The prompt forbids those.

Only the server with the simulator lock does this. Each pass looks for all balls of the match without a line, so whatever a crash left behind is repaired.

## The ball comes first

On 0.1 CPU a burst of requests could hold up a ball by more than a second. Two things prevent that. A ball is stored in one trip to the database, and `server/ball-first.js` makes API requests wait from 150 ms before a ball is due until it has been sent.

## Innings summary

When an innings ends, `server/summary/` shows its total and exactly 3 highlights: the top scorer, the best bowling and the biggest over.

1. `facts.js` picks these four facts and writes a template line for each. The templates go out at once.
2. The AI gets the facts, not the scorecard, and words one line for each.
3. `check.js` compares each line with its own fact. Every number must be the right one for its unit, so "65 off 48 balls" passes and "48 off 65 balls" does not. No other player or team may be named. A line that fails keeps its template.
4. Who won, or what is needed to win, is always added by code.

Good lines are cached like commentary, and facts that failed 3 times are not tried again. If the server stops while the AI is answering, that summary keeps its templates.

## Ask the match: why it cannot invent a number

The AI only chooses which question was asked. `understand.js` gets back something like `{"name": "batter_stats", "player": "Menon"}` and throws away anything of another shape. `queries.js` then reads the scorecard and fills in a fixed sentence. The AI never sees the scorecard, and nothing it writes is shown.

Behind Render, `req.ip` would be a proxy's address and all guests would share one limit. `server/proxies.js` lists the proxies to skip.

## Voice

The browser does the listening and speaking (`client/src/voice.js`), and only after the button is pressed. The browser may send the sound to its maker's speech service. The recognised text goes to the normal Ask endpoint. Hindi arrives in Devanagari, so `server/ask/hindi.js` turns names such as मेनन into Latin letters before they are compared with the players. Answers are in English. Only a spoken question gets a spoken answer.

## Offline

`client/public/sw.js` is network first: with a connection, the page and the score always come from the server, so nobody stays on an old version. It keeps one copy of the page, its assets and the match, and uses them only when the server cannot be reached. Login, chat, predictions, the leaderboard and Ask are never touched. A saved match carries the time it was saved, which the page shows as "Offline, last updated at …".

## AI

The app runs fully without AI keys. With them, `server/ai/client.js` asks the models below. Moderation and Ask try three, in this order: `gemini-3.1-flash-lite`, then `openai/gpt-oss-20b` and `openai/gpt-oss-120b` on Groq. Each gets half of the time left, so of moderation's 3 seconds Gemini gets 1.5. A model that is paused or out of budget is skipped at once.

- **Privacy:** the text of chat messages is sent to Google or Groq for moderation, and the text of questions to understand them, without the sender's name, email or id. On Gemini's free tier, Google may use it to improve its products. Chat text is never logged.
- **Quotas:** each model has its own limit per minute and per day, set in `.env` (see `.env.example`). Commentary has its own model and no fallback, so it cannot use up the quota for chat. After a 429, a 403 or 3 errors in a row, a model is paused for a minute, and longer each time.
- **Startup:** the server reads each provider's model list once while it starts. The first `fetch` is expensive on 0.1 CPU, and during a match it made balls more than a second late.
- **Models:** the IDs were checked in the providers' docs on 26 December 2026. Models retire, so run the check below when AI stops answering.

`npm run ai:check` makes about 26 real calls (14 with `-- --quick`) with the keys in `.env`. It shows whether the models exist and answer as expected, 12 real commentary lines, and the answers to 8 questions.

