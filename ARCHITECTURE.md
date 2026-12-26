# Architecture

Krikbuzz Live is a Node/Express API with a WebSocket hub, a MongoDB store and a React (Vite) client. One backend process owns the ball simulator, the WebSocket fan-out, prediction settlement and AI commentary.

## Diagram

```mermaid
flowchart LR
    subgraph Client["React + Vite client (mobile-first)"]
        UI[Scoreboard, feed, predictions,\nleaderboard, chat, Ask the match]
        WSC[useMatchSocket\nlastSeq + reconnect]
    end
    subgraph Server["Node / Express process"]
        API[REST API\nauth, matches, predictions,\nchat, ask]
        SIM[Ball simulator\ndemo match, 1 ball / 2 s]
        BUS[matchEvents\nEventEmitter]
        HUB[WebSocket hub\n/ws?matchId&since]
        SET[Settlement worker]
        COM[Commentary worker]
        AI[aiProvider\nGroq / Gemini]
    end
    DB[(MongoDB\nusers, matches, balls,\npredictions, chat)]

    UI -- HTTP + Bearer JWT --> API
    WSC -- WebSocket --> HUB
    SIM -- 1. insert Ball seq N --> DB
    SIM -- 2. checkpoint Match.lastSeq --> DB
    SIM -- 3. emit ball --> BUS
    BUS --> HUB
    BUS --> SET
    SET --> DB
    SET -- leaderboard event --> HUB
    COM -- reads pending balls --> DB
    COM --> AI
    API -- moderate, ask --> AI
    API --> DB
    HUB -- replay missed balls --> DB
```

## Data model (MongoDB, Mongoose)

| Collection | Key fields | Indexes and rules |
|---|---|---|
| `users` | name, email, bcrypt password (`select: false`), `role` = `fan` or `admin` | unique email |
| `matches` | `matchId` (`demo`), `lastSeq`, teams, `scoreboard`, per-player `stats` | unique `matchId`. `lastSeq` is the checkpoint |
| `balls` | `matchId`, `seq`, innings, over, runs, extras, `isLegal`, `isWicket`, scoreboard snapshot, `commentary`, `commentaryStatus` | **unique `(matchId, seq)`**, so a sequence number can never repeat |
| `predictions` | `userId`, `matchId`, cycle, innings, over, `bucket`, `status` (`pending`, `scored`, `void`), `points` | **unique `(userId, matchId, matchCycle, innings, over)`**, one prediction per fan per over |
| `chats` | `matchId`, `userId`, `name`, `text` (at most 300 characters) | index `(matchId, createdAt, _id)` for paging |

## Request and data flows

**Ball pipeline (M2, M3).** The simulator is serialized through one promise chain. For each delivery it (1) computes the scoreboard with the pure engine in `engine/cricket.js`, (2) inserts the ball with the next `seq`, (3) advances `Match.lastSeq` with a compare-and-set (`lastSeq: seq - 1`), then (4) emits the event on `matchEvents`. On boot it replays any ball that was inserted but not checkpointed, so a crash never loses or duplicates a delivery. Only legal balls count towards overs. The run rate is computed from legal balls.

**Fan-out and reconnect (M3).** A client opens `/ws?matchId=<id>&since=<seq>`. The hub subscribes it and buffers live balls in `ws.pending` while it reads the missed balls from MongoDB in batches of 100, in `seq` order. It then flushes the buffer and switches to live delivery with no `await` in between, so the replay and the live stream cannot interleave or skip. A client that falls behind, such as a slow socket or a sequence gap, is closed with code 1013 and told to reconnect with `since`. The REST endpoint `GET /api/matches/:id/balls?since=` returns the same data for clients without a socket.

**Predictions (M4).** The next open over is computed on the server from the scoreboard and whether any ball of the current over exists. Once a ball of an over has been bowled, that over is locked and the request returns 409. Duplicates are rejected by the unique index. On `overComplete` the settlement worker scores pending predictions (10 for the right bucket, 3 for the adjacent one, 0 otherwise), voids overs that never finished, then pushes a `leaderboard` event over the WebSocket. Settlement is idempotent, because it only updates `pending` rows.

**Chat (M5).** `POST /chat` requires a fan token. The server applies a sliding-window limit of 5 messages per 10 seconds per user, reserved before the AI call so concurrent requests share one budget. The message then goes to AI moderation. Blocked messages return **422**. If moderation is unavailable the request returns 503 and nothing is stored, so abuse cannot slip through during an outage. Accepted messages are stored and broadcast to the match.

**AI (M6).**
- *Commentary:* a background worker writes one line per ball from that ball's stored data only, never in the request path of the live feed. If the provider fails or exceeds its quota the ball gets a deterministic fallback line, and the score feed is unaffected.
- *Ask the match:* the question is mapped to a fixed set of verified fact strings built from stored data (`matchFacts`). The LLM can only choose which fact identifier applies, or `unsupported`. It never writes numbers. Unsupported, ambiguous or injection-style questions return a fixed refusal. If the provider is down, the stored fact is returned directly.

## Auth and roles (M1)

Passwords are hashed with bcrypt. Tokens are HS256 JWTs that expire after 1 hour. The `authenticate` middleware re-loads the user on every request, and `authorize("fan")` / `authorize("admin")` enforce roles on the server. `/simulate` is admin only. Admins are created with `npm run create-admin`, never through signup.

## Design decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| MongoDB as the source of truth, with the database `seq` as the ordering key | Replay is a simple `seq > since` query, and the unique index gives exactly-once storage | Replay reads hit the database |
| Insert the ball first, then checkpoint, then broadcast | Crash-safe: a durable ball is always recovered and re-published | Two writes per ball |
| A pending buffer during replay | Guarantees no gap and no reorder for reconnecting clients | Extra memory per reconnecting client (capped at 1000) |
| AI never produces facts | Prevents invented stats, and the feed does not depend on a provider | Ask the match answers a fixed set of question types |
| Fail closed for moderation | Abuse cannot get through if the provider is down | Chat is unavailable during an AI outage |
| Single instance with an in-process hub and rate limits | Simple and correct for the demo | Does not scale horizontally (see below) |

## What breaks first at 100,000 fans

1. **One Node process holds every socket.** Memory and CPU for the fan-out fail first. `WS_MAX_CLIENTS` caps it at 500 today and returns 503 past that.
2. **Reconnect storms.** A network blip that reconnects thousands of fans at once makes thousands of `balls` queries to MongoDB.
3. **In-memory state.** The chat limiter and the single-simulator assumption are per process.

Fix (good-to-have G1, not built): run N hub instances behind a load balancer. Elect one simulator (a leader lock) that publishes balls to Redis pub/sub, and have each hub fan out to its own sockets. Serve recent replay from a Redis ring buffer of the last few hundred balls and fall back to MongoDB for older ones. Move the rate limiter to Redis and add a CDN in front of the static client.

## Not implemented

G1 (Redis scaling) and G2 (innings summary) are not implemented. The bonus features use a service worker for offline app assets and Web Push, local storage for public score snapshots, and browser speech recognition for editable questions. See the README for device requirements.
