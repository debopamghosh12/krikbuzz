# Krikbuzz Live: specification

- **Part A** is the assignment as given. It always wins.
- **Part B** is our own decisions for things Part A leaves open. The assignment's tests may not know these names, so nothing in Part B may change a path or field named in Part A.

---

# Part A: Assignment (as given)

## Krikbuzz Live: a live cricket match centre with AI

### Overview

India watches cricket on its phone. When a match is on, millions of fans open the same screen at the same second: the score must update in under a second for everyone, a fan who loses network must catch up without missing a ball, and the app should feel alive with commentary, predictions and chat. Build Krikbuzz Live: a real-time match centre that any fan would keep open through a match.

### Architecture expected

- Web client (mobile-first) with a live scoreboard, ball-by-ball feed, predictions, leaderboard, fan chat and "Ask the match".
- API (auth, matches, predictions, chat, ask) and a WebSocket hub that fans out every ball to every connected fan.
- A ball simulator (you build it) that drives an always-live demo match with id `demo`, at least one ball every 3 seconds, looping forever.
- Persistent storage for users, balls, predictions and chat. An LLM for commentary, Q&A and moderation (Gemini, Groq, OpenRouter, Bedrock...).

### Tech stack

Any. Suggested: Next.js or React, Node (Express or NestJS) or Python (FastAPI) or Java (Spring Boot), Postgres or MongoDB, ws / Socket.IO / native WebSockets, Redis for pub/sub if you scale out.

### Required contract (our tests use it)

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{email,password,name}` and `POST /api/auth/login` `{email,password}` → `{ "token": "...", "user": {...} }`. Bearer token auth.
- `GET /api/matches`; `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }` every ball after seq.
- WebSocket at `/ws?matchId=<id>&since=<seq>`; every ball is a JSON message with `"type": "ball"` and an increasing integer `"seq"`.
- `POST /api/matches/:id/predictions` `{innings, over, bucket}` with bucket `0-5`, `6-10` or `11+`.
- `GET /api/matches/:id/leaderboard`; `POST /api/matches/:id/chat` `{text}`; `POST /api/matches/:id/ask` `{question}` → `{ "answer": "..." }`.
- `POST /api/matches/:id/simulate` is admin only.

### Core requirements

#### Mandatory

- **M1 Auth and roles:** sign up and log in; roles fan and admin enforced on the server.
- **M2 Live feed:** every delivery stored with a sequence number; scoreboard with runs, wickets, overs (legal balls only) and run rate, correct to the ball.
- **M3 Realtime:** WebSocket fan-out to every fan of a match within 1 second; a reconnecting client sends its last seq and gets every missed ball, in order, before live ones.
- **M4 Predictions:** before each over, fans predict the runs bucket for the next over. Locked when the over starts, one prediction per fan per over, scored after the over (10 for the right bucket, 3 for the next one), live leaderboard.
- **M5 Fan chat:** realtime chat per match, a rate limit (5 messages per 10 seconds), and AI moderation that blocks abuse (HTTP 422).
- **M6 AI:** (a) one line of AI commentary for every ball, generated from the ball data only and never blocking the live feed; (b) "Ask the match" answers questions like "who is the top scorer?" from your stored data, never inventing a number, and refusing what the data can't answer.
- **M7 Product quality:** responsive mobile UI, loading, empty and error states, keyboard and screen-reader basics.

#### Good to have

- **G1** Scale the WebSocket hub across 2 instances with Redis pub/sub.
- **G2** An AI innings summary with 3 highlights when an innings ends.

#### Bonus

Push notifications for wickets. A PWA that works offline for the scorecard. Voice "Ask the match".

### Evaluation checklist

| Area | What we look for | Points |
|---|---|---|
| Auth and roles | Secure auth, roles on the server | 10 |
| Live feed and data model | Sequenced balls, replay, correct scorecard | 12 |
| Realtime | Our test: 50 clients on your live link, every ball to every client within 1 s; reconnect replay | 20 |
| Predictions and leaderboard | Locking, scoring, no double predictions | 15 |
| Fan chat | Realtime, rate limit, AI moderation | 10 |
| AI features | Grounded commentary and answers, guardrails | 18 |
| Engineering | Contract tests, unit tests, docs, commits, UX | 15 |
| Bonus | Any bonus feature, working live | +30 |

Walkthrough will ask about: how a reconnecting fan gets missed balls, how you stop the AI from inventing stats, and what breaks first at 100,000 fans.

---

# Part B: Our decisions

## B1. Naming

JSON fields and database columns use `snake_case`. The only exceptions are names fixed by Part A, such as the `matchId` query parameter.

## B2. Ball

The same object is returned by `/balls` and sent over the WebSocket.

```json
{
  "type": "ball",
  "seq": 1042,
  "match_id": "demo",
  "run_id": 5,
  "innings": 1,
  "over": 15,
  "delivery": 3,
  "is_legal": true,
  "batter": "A. Rao",
  "non_striker": "K. Menon",
  "bowler": "S. Pillai",
  "runs": 1,
  "batter_runs": 1,
  "extras": { "wides": 0, "no_balls": 0, "byes": 0, "leg_byes": 0 },
  "wicket": null,
  "score": { "runs": 118, "wickets": 4, "overs": "14.3", "run_rate": 8.14 },
  "created_at": "2026-12-23T14:30:00.000Z"
}
```

- `over` is 1-based. `delivery` counts every delivery in the over from 1, including wides and no-balls.
- `runs` is the total for the delivery: `batter_runs` plus all extras.
- `batter` and `non_striker` are the players at each end before the ball is bowled.
- `score` is the innings score after the ball. `run_rate` is rounded to 2 decimals.
- `wicket` is `null` or `{ "kind": "caught", "player_out": "A. Rao", "fielder": "R. Das" }`.
- `kind` is `bowled`, `caught`, `lbw`, `stumped` or `run_out`. `fielder` is `null` when it does not apply.
- Player names are unique within a match, so they identify players.

## B3. Match list

`GET /api/matches`

```json
{
  "matches": [
    {
      "id": "demo",
      "status": "live",
      "teams": ["Kolkata Comets", "Mumbai Mariners"],
      "run_id": 5,
      "innings": 1,
      "batting_team": "Kolkata Comets",
      "score": { "runs": 118, "wickets": 4, "overs": "14.3", "run_rate": 8.14 },
      "target": null,
      "last_seq": 1042
    }
  ]
}
```

## B4. Match detail

`GET /api/matches/:id` returns every field of a match list item at the top level, plus:

```json
{
  "over": 15,
  "run_start_seq": 925,
  "result": null,
  "scorecard": {
    "innings": [
      {
        "innings": 1,
        "batting_team": "Kolkata Comets",
        "bowling_team": "Mumbai Mariners",
        "runs": 118,
        "wickets": 4,
        "legal_balls": 87,
        "overs": "14.3",
        "run_rate": 8.14,
        "extras": { "wides": 5, "no_balls": 1, "byes": 0, "leg_byes": 2, "total": 8 },
        "batting": [
          { "name": "A. Rao", "runs": 42, "balls": 30, "fours": 4, "sixes": 1, "strike_rate": 140, "out": false, "dismissal": null }
        ],
        "bowling": [
          { "name": "S. Pillai", "legal_balls": 15, "overs": "2.3", "runs": 21, "wickets": 1, "economy": 8.4 }
        ],
        "fall_of_wickets": [
          { "wicket": 1, "runs": 23, "overs": "3.2", "player": "V. Nair" }
        ],
        "striker": "A. Rao",
        "non_striker": "K. Menon",
        "bowler": "S. Pillai"
      }
    ]
  }
}
```

- The numbers in these examples show shape only.
- `over` is the over in progress. Between overs, it is the over about to start.
- `oldest_seq` is also returned at the top level: the seq of the oldest ball still stored (see B8). Before the first ball it is 1.
- `dismissal` is `null` for a batter who is not out, otherwise text in scorecard style: `"b S. Pillai"`, `"lbw b S. Pillai"`, `"c R. Das b S. Pillai"`, `"c & b S. Pillai"`, `"st R. Das b S. Pillai"` or `"run out (R. Das)"`.
- Innings 2 opens as soon as innings 1 ends. After the last ball of a run, the final score and `result` stay until the first ball of the next run.
- `run_start_seq` is the seq of the first ball of the current run. A client opens the current match with `since = run_start_seq - 1`.
- `result` is `null` until the run ends, then `{ "winner": "Kolkata Comets", "text": "Kolkata Comets won by 12 runs" }`. `winner` is `null` for a tie.

## B5. Cricket details

- When a batter is out, the new batter takes the end of the player who was out. After a run-out, first apply the strike change for completed runs.
- On the last ball of an over, the new batter comes in first, then the ends swap.
- A stumping can happen on a wide. It is credited to the bowler.
- Free hits and super overs are not modelled.

## B6. HTTP errors

Every error returns `{ "error": "Human-readable message" }`.

| Status | When |
|---|---|
| 400 | Invalid input, including a `since` that is not an integer of 0 or more |
| 401 | Missing or invalid token |
| 403 | Logged in without the required role |
| 404 | Unknown match, unknown `/api` route, or a match that is not in the history (B19) |
| 409 | Email already used, duplicate prediction, or prediction for an over that has started |
| 422 | Chat message blocked by moderation |
| 429 | Too many failed logins, chat messages or questions |
| 500 | Unexpected error, with no internal details in the response |
| 503 | This server is not bowling (`/simulate`), or too many password checks or predictions are waiting |

Over HTTP, a missing `since` means 0.

## B7. WebSocket edge cases

- For bad input, accept the connection, send `{ "type": "error", "error": "..." }`, then close it.
- Close code `4400`: missing `matchId`, or an invalid `since`.
- Close code `4404`: unknown match.
- A missing `since` means live balls only, with no replay.
- For a valid connection, `{ "type": "hello", "last_seq": 1042, "oldest_seq": 1 }` is the first message. `last_seq` is the newest ball when the client joined: balls up to it are replay, balls after it are live.
- After hello, the client gets every ball after `since`, in order, exactly once: first the missed ones, then live ones.
- A `since` greater than `last_seq` is treated as live only.
- A `since` older than `oldest_seq - 1` starts from the oldest stored ball.
- A client may send `{ "type": "ping", "t": <number> }` and gets `{ "type": "pong", "t": <same>, "server_time": <ms since 1970> }`. Any other message is ignored.
- A client that reads too slowly is disconnected without a close code. It should reconnect with its last seq.
- When the server shuts down, the close code is `1001`.
- If a closing connection has not ended within 2 seconds, the server drops it.
- Match ids are looked up in the database. If that lookup fails, the close code is `1011`, without an error message, because it is temporary. A client stops after an `error` message and retries after any other close.

## B8. Retention

- The balls of the current run and the 5 runs before it are kept. When a new run starts, older balls are deleted in the background.
- `match_runs` rows are never deleted, and `seq` never resets.
- `/balls` can only return stored balls. If `since` is below `oldest_seq - 1`, the balls in between are gone and the response starts at `oldest_seq`.

## B9. Scoring engine

`buildScorecard(deliveries, teams)` takes the two teams as a second argument, because deliveries do not contain team names or the batting order. The first team bats first.

## B10. Auth and roles

| Request | Answer |
|---|---|
| `POST /api/auth/signup` `{email,password,name}` | 201 `{ "token": "...", "user": {...} }` |
| `POST /api/auth/login` `{email,password}` | 200 `{ "token": "...", "user": {...} }` |
| `GET /api/auth/me` | 200 `{ "user": {...} }` |
| `POST /api/matches/:id/simulate` `{balls}`, admin only | 200 `{ "balls": [...] }` in the B2 shape |

- `user` is `{ "id": 7, "email": "asha@example.com", "name": "Asha", "role": "fan" }`.
- Emails are trimmed and stored in lowercase. A name is 1 to 40 characters, a password at least 8 characters and at most 72 bytes.
- Signup always creates a `fan`. A `role` in the request is ignored. The admin comes from `ADMIN_EMAIL` and `ADMIN_PASSWORD` at startup.
- Tokens are JWTs signed with HS256, valid for 7 days, sent as `Authorization: Bearer <token>`. The role is read from the database on every request, never from the token.
- A wrong password and an unknown email give the same 401.
- After 10 failed logins for one email within 15 minutes, login returns 429, even with the right password. Only wrong passwords count, and a successful login resets the count.
- `/simulate` bowls `balls` extra balls now, from 1 to 6, default 1. The regular schedule does not change. It returns 503 if this server does not hold the simulator lock.

## B11. Predictions and leaderboard

| Request | Answer |
|---|---|
| `POST /api/matches/:id/predictions` `{innings, over, bucket}`, login required | 201 `{ "prediction": {...} }` |
| `GET /api/matches/:id/predictions/me`, login required | 200 `{ "run_id": 5, "predictions": [...] }`, the user's predictions for the current run |
| `GET /api/matches/:id/leaderboard` | 200 `{ "leaderboard": [...] }`, the top 50 over all runs. `?run=current` counts the current run only |

A prediction:

```json
{
  "id": 31, "match_id": "demo", "run_id": 5, "innings": 1, "over": 15, "bucket": "6-10",
  "status": "scored", "runs": 8, "points": 10, "created_at": "2026-12-25T14:30:00.000Z"
}
```

- `status` is `pending` (`runs` and `points` are `null`), `scored`, or `void` (`runs` is `null`, `points` is 0).
- `innings` is 1 or 2 and `over` is 1 to 20, both as numbers. Anything else is a 400.
- A prediction belongs to the current run. Any over that has not started can be predicted, also in innings 2 during innings 1.
- An over is locked (409) once its first delivery is stored, wides and no-balls included. When an innings ends, its remaining overs are locked. After the result everything is locked until the first ball of the next run, so over 1 of innings 1 can only be predicted before the very first run.
- One prediction per user, run, innings and over. A second one is a 409, and a prediction cannot be changed.
- The runs of an over include extras. The right bucket gives 10 points, a neighbouring one 3, otherwise 0. `0-5` and `11+` are not neighbours.
- If an innings ends during an over, that over is scored on the runs made. An over that was never bowled is void.

A leaderboard row is `{ "rank": 1, "user_id": 7, "name": "Asha", "points": 23, "correct": 2, "predictions": 3 }`.

- Only scored predictions count. Pending and void ones do not, and someone without a scored prediction is not listed.
- Equal points share a rank: 1, 2, 2, 4.

After each over, everyone watching gets this WebSocket message:

```json
{ "type": "over_result", "run_id": 5, "innings": 1, "over": 15, "runs": 8, "bucket": "6-10", "leaderboard": [] }
```

- `leaderboard` is the top 10 of the current run.
- It has no `seq` and is not replayed. After a reconnect, a client reads the two GET endpoints. It can be repeated when another server takes over.

## B12. Fan chat

| Request | Answer |
|---|---|
| `POST /api/matches/:id/chat` `{text}`, login required | 201 `{ "message": {...} }` |
| `GET /api/matches/:id/chat` | 200 `{ "messages": [...] }`, the newest 50, oldest first |

A message is `{ "id": 12, "user_id": 7, "name": "Asha", "text": "What a shot!", "created_at": "2026-12-26T14:30:00.000Z" }`.

- `text` is trimmed and has 1 to 300 characters. Control characters become spaces. It is plain text and may contain HTML, so a client must show it as text.
- The newest 500 messages of a match are kept.
- Each user can send 5 messages in any 10 seconds, then gets 429 with a `Retry-After` header in seconds. Blocked messages count. Invalid ones (400) do not.
- A message blocked by moderation gets 422. It is not stored and nobody else sees it.
- Everyone watching gets `{ "type": "chat", "message": {...} }` over the WebSocket. It has no `seq` and is not replayed. After a reconnect, a client reads the GET endpoint and removes duplicates by `id`.

## B13. AI and moderation

- A message is first checked by a local filter for clear abuse in English, Hindi and Hinglish. Then an AI model judges it. Up to three models are tried in turn (Gemini, then two on Groq), 3 seconds in all. If none answers, or there is no key or quota, the local filter decides.
- **The text of a chat message is sent to an AI provider (Google Gemini, or Groq as the fallback) for moderation.** The sender's name, email and id are not sent. The page says so next to the message box.
- The AI's answer must be exactly `{ "allowed": true, "category": "ok" }` or `{ "allowed": false, "category": "abuse" | "hate" | "threat" | "harassment" | "sexual" }`. Anything else counts as no answer.
- AI is optional and never needed for the live feed.
- Commentary facts and Ask questions are sent to the same providers, see B14 and B15. No names, emails or ids of users are sent.

## B14. Commentary

`GET /api/matches/:id/commentary?since=<seq>` returns `{ "commentary": [...] }`, one line for each stored ball with seq > since, ascending. `since` works as in `/balls`: missing means 0, invalid is 400. A line is:

```json
{ "seq": 1043, "text": "Menon launches Pillai for a huge six!", "source": "ai" }
```

- `source` is `"ai"`, or `"template"` for a line built by code.
- Everyone watching gets `{ "type": "commentary", "seq", "text", "source" }` over the WebSocket, after the ball. The same seq can come again: an AI line replaces its template. Commentary is not replayed. After a reconnect, a client reads the GET endpoint.
- The balls themselves never change. A line is deleted with its ball.
- The AI gets only these facts of each ball: over, bowler, batter, runs, extras, wicket, and the score after it. Lines are kept by a hash of the facts and the prompt version, so a repeated script needs no new AI calls.
- New balls go to the AI in batches of up to 16, at most one call every 40 seconds and one at a time. A call waits until 8 balls are in the queue, or the oldest has waited 2 minutes. After 3 rejected lines for the same facts, the AI is not asked about them again. Only `gemini-3.5-flash-lite` is used. If it fails, the templates stay.
- An AI line is shown only if code finds all of this true: at most 140 characters, every number is in the facts and used for the right thing, no name outside the facts, and nothing that contradicts the result, the extras or the wicket.

## B15. Ask the match

`POST /api/matches/:id/ask` `{question}`, with or without login, returns 200:

```json
{ "answer": "P. Sen is the top scorer of the match with 13 runs off 7 balls.", "source": "top_scorer", "as_of_seq": 22 }
```

- `question` is trimmed and has 1 to 300 characters, otherwise 400. An invalid token counts as no login.
- 20 questions a minute for each user, or for each IP address without a login, then 429 with `Retry-After`.
- **The AI never writes the answer and never sees the scorecard.** It turns the question into at most 3 queries from a fixed list, with an innings or a player name. Code checks them, runs them on the stored balls and fills in fixed sentences.
- Queries: `score`, `top_scorer`, `batter_stats`, `bowler_stats`, `best_bowler`, `run_rate`, `target_and_required`, `current_players`, `last_ball`, `last_over`, `over_summary`, `extras`, `boundaries`, `wickets`, `result`. Ties name everyone.
- `source` is the query name, several joined with `", "`, or `"refused"`. Refused are: anything the scorecard cannot answer, an unknown or ambiguous player, and questions nobody understood while the AI was unavailable.
- Player names may be surnames and have small typos. The number of an over is read from the question by code.
- The match is known only as far as `as_of_seq`. If something does not exist yet, such as a result, the answer says so.
- The question is sent to the AI provider, with the two team names. How a question was understood is remembered, never its answer. Questions about predictions, averages and careers are refused without asking the AI.
- At most 200 questions a day go to the AI, so that moderation keeps most of the shared quota. After that, and whenever the AI is unavailable, common questions are recognised by keywords.
- The question may be in Hindi, also in Devanagari. The answer is in English.

## B16. Innings summary

`GET /api/matches/:id/summaries` returns `{ "summaries": [...] }`: the finished innings of the current run, innings 1 first. A summary is:

```json
{
  "run_id": 5,
  "innings": 1,
  "batting_team": "Kolkata Comets",
  "text": "Kolkata Comets made 155/5 in 20.0 overs, at 7.75 runs an over. Mumbai Mariners need 156 to win.",
  "highlights": [
    "K. Menon made the most runs: 65 off 48 balls, with 5 fours and 3 sixes.",
    "O. Mathew had the best bowling figures: 2 wickets for 39 runs in 4.0 overs.",
    "Over 17, bowled by O. Mathew, brought 21 runs. No other over had more."
  ],
  "source": "template"
}
```

- There are always exactly 3 highlights: top scorer, best bowling, biggest over. Code picks them.
- `source` is `"ai"` if the AI worded all four lines, `"template"` if none, and `"mixed"` otherwise. The sentence about the target or the result is always written by code.
- Everyone watching gets `{ "type": "innings_summary", ... }` with the same fields when the innings ends, and again when better words arrive. It has no `seq` and is not replayed.
- An AI line is shown only if every number is the fact's own and has the right unit, and no other player or team is named. The AI gets only the four facts. It uses the commentary model and cache, and is asked at most 3 times about the same fact.

## B17. Offline

- The service worker saves only the page, its assets and icons, `GET /api/home`, `GET /api/matches`, `GET /api/matches/:id` and `GET /api/matches/:id/history`. The saved page opens at every address. It uses them only when the server cannot be reached or answers with a 5xx.
- A saved API answer has the extra response header `x-saved-at`, an ISO time. The server never sends it.

## B18. Teams and fixtures

- Every run of the demo match can have other teams. `teams`, and every player name, belong to the run in `run_id`. The first team bats first.
- There are 6 fictional teams of 11 and a fixed table of 12 fixtures, one for each match script (`server/simulator/fixtures.js`). The same script always has the same fixture. The same two teams never meet twice in a row.
- A run's teams are stored in `match_runs.teams` with its first ball. `NULL` means the teams in `matches.teams`, as for runs from before this column.
- The fields of a ball have not changed, and a ball does not name its teams. When `run_id` changes, a client must read `GET /api/matches/:id` before it shows the new score.
- `TEAM_VARIETY=off` gives new runs the teams in `matches.teams`. A run in progress keeps its teams.
- Ask answers a question about a player of another team with "K. Menon plays for Kolkata Comets and is not in this match.", and `source` is `"refused"`.

## B19. Match history

`GET /api/matches/:id/history` returns the finished runs whose balls are still stored, newest first, at most 5:

```json
{
  "history": [
    {
      "run_id": 41,
      "teams": ["Kolkata Comets", "Mumbai Mariners"],
      "innings": [
        { "runs": 155, "wickets": 6, "overs": "20.0" },
        { "runs": 131, "wickets": 10, "overs": "18.2" }
      ],
      "result": { "winner": "Kolkata Comets", "text": "Kolkata Comets won by 24 runs" },
      "finished_at": "2026-12-26T15:30:00.000Z"
    }
  ]
}
```

- A run is finished when the first ball of the next run is stored. So the current run is never in the list, not even with its result.
- `teams` are in batting order, and `innings[0]` is the innings of `teams[0]`. `finished_at` is the `created_at` of the run's last ball.
- A run with a missing ball is left out.

`GET /api/matches/:id/history/:runId` returns `{ "scorecard": { "innings": [...] } }`, the same `scorecard` as in B4, rebuilt from the run's balls.

- `400`: `runId` is not an integer of 1 or more. `404`: the run is not in the list, because it is unknown, not finished or deleted.
- Both answers are kept in memory: the list until a new run starts, a scorecard until its run leaves the list.

## B20. Pages and home

| Path | Page |
|---|---|
| `/` | Home: the live match, recent results, coming matches and match reports |
| `/match/demo` | The live match |
| `/match/demo/history/:runId` | The scorecard of a finished match |
| anything else | "Page not found", with status 404 |

All pages are the same HTML file. A request that does not accept `text/html` gets the JSON 404 for a path without a file.

`GET /api/home` returns what the home page shows:

```json
{
  "live": { "id": "demo", "run_id": 42, "...": "every field of B4", "balls": [] },
  "recent": [],
  "upcoming": [
    { "teams": ["Lucknow Lynx", "Kolkata Comets"], "estimated_start": "2026-12-26T16:20:00.000Z" }
  ],
  "reports": [
    { "run_id": 41, "headline": "Jaipur Jackals defend 172", "text": "...", "finished_at": "2026-12-26T16:09:00.000Z" }
  ]
}
```

- `live` is the match detail of B4, plus `balls`: the last 6 balls (B2), oldest first. A page follows it with `/ws?since=<live.last_seq>`.
- `recent` is the history of B19. `reports` has one report for each of its matches, in the same order.
- `upcoming` has the next 3 matches: only the teams, in batting order, and an estimate that assumes 230 balls for a match. With `TEAM_VARIETY=off` the teams are those in `matches.teams`.
- Reports are written by code from the scorecard and the balls, never by AI. The kind of match picks the sentences: tie, close chase, close defence, collapse, big win, chase or defence. The same match always gives the same report.
- `live` is kept in memory until the next ball, and the rest until a new run starts.
