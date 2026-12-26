# Architecture

Krikbuzz Live is a Node/Express API with a WebSocket hub, a MongoDB store and a React (Vite) client. One backend process owns the ball simulator, the WebSocket fan-out, prediction settlement and AI commentary.

## Deployment and data flow

The browser loads static files from Render and connects directly to the API service over HTTPS and WSS. The two services have separate origins. [server.js](backend/src/server.js) starts the simulator after database initialization and attaches the hub to the same HTTP server as Express.

```mermaid
flowchart TD
    UI["React match centre"] -->|HTTPS| API["Express routes"]
    UI <-->|WSS| HUB["WebSocket hub"]
    UI <-->|Offline assets and alerts| SW["Service worker"]
    API --> DB[(MongoDB Atlas)]
    API -->|Moderation and fact selection| AI["Groq or Gemini"]
    SIM["Demo simulator"] -->|Insert ball and checkpoint| DB
    SIM -->|Emit ball| BUS["matchEvents"]
    BUS --> HUB
    DB -->|Ordered replay| HUB
    BUS --> SET["Prediction settlement"]
    SET --> DB
    SET -->|Leaderboard| HUB
    COM["Commentary worker"] <-->|Read pending and store result| DB
    COM --> AI
    COM -->|Commentary update| HUB
    BUS --> PUSH["Wicket notifier"]
    PUSH --> DB
    PUSH -->|Web Push| SW
```

## Data model (MongoDB, Mongoose)

| Collection | Key fields | Indexes and rules |
|---|---|---|
| `users` | name, email, bcrypt password (`select: false`), `role` = `fan` or `admin` | unique email |
| `matches` | `matchId` (`demo`), `lastSeq`, teams, `scoreboard`, per-player `stats` | unique `matchId`. `lastSeq` is the checkpoint |
| `balls` | `matchId`, `seq`, innings, over, runs, extras, `isLegal`, `isWicket`, scoreboard snapshot, `commentary`, `commentaryStatus` | **unique `(matchId, seq)`**, so a sequence number can never repeat |
| `predictions` | `userId`, `matchId`, cycle, innings, over, `bucket`, `status` (`pending`, `scored`, `void`), `points` | **unique `(userId, matchId, matchCycle, innings, over)`**, one prediction per fan per over |
| `chats` | `matchId`, `userId`, `name`, `text` (at most 300 characters) | index `(matchId, createdAt, _id)` for paging |
| `commentarybudgets` | Request and token usage, provider cooldowns | Namespaced keys, three-day TTL on creation time |
| `pushkeys` | VAPID public and private keys | The demo key survives deployments. Only the public key is returned. |
| `wicketsubscriptions` | User ID, endpoint, browser keys and expiry | Unique endpoint, one document per user, TTL cleanup |

## Reconnect example

```mermaid
sequenceDiagram
    participant C as Browser
    participant H as Hub
    participant D as MongoDB
    C->>H: Reconnect with since=42
    H->>H: Subscribe and buffer incoming deliveries
    H->>D: Read seq greater than 42 in order
    H->>H: Delivery 45 arrives during the query
    D-->>H: Deliveries 43 and 44
    H-->>C: 43 then 44
    H-->>C: Drain 45 once
    H-->>C: Continue with live delivery 46
```

If the database also returns 45, the hub removes that sequence from the buffer. A reconnect always starts from the last contiguous delivery the browser processed. Secondary events do not advance that cursor. See [hub.js](backend/src/websocket/hub.js) and [useMatchSocket.js](frontend/src/hooks/useMatchSocket.js).

## Request and data flows

**Ball pipeline (M2, M3).** The simulator is serialized through one promise chain. For each delivery it (1) computes the scoreboard with the pure engine in `engine/cricket.js`, (2) inserts the ball with the next `seq`, (3) advances `Match.lastSeq` with a compare-and-set (`lastSeq: seq - 1`), then (4) emits the event on `matchEvents`. On boot it replays any ball that was inserted but not checkpointed, so the scoreboard can recover after an interrupted write. Only legal balls count towards overs. The run rate is computed from legal balls.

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
| MongoDB as the source of truth, with the database `seq` as the ordering key | Replay is a simple `seq > since` query, and the unique index rejects duplicate sequence keys | Replay reads hit the database |
| Insert the ball first, then checkpoint, then broadcast | A missed broadcast can be recovered from the durable delivery log | Two writes per ball |
| A pending buffer during replay | Guarantees no gap and no reorder for reconnecting clients | Extra memory per reconnecting client (capped at 1000) |
| AI never produces facts | Prevents invented stats, and the feed does not depend on a provider | Ask the match answers a fixed set of question types |
| Fail closed for moderation | Abuse cannot get through if the provider is down | Chat is unavailable during an AI outage |
| Single instance with an in-process hub and rate limits | Simple and correct for the demo | Does not scale horizontally (see below) |

## What breaks first at 100,000 fans

1. **One Node process holds every socket.** Memory and CPU for the fan-out fail first. `WS_MAX_CLIENTS` caps it at 500 today and returns 503 past that.
2. **Reconnect storms.** A network blip that reconnects thousands of fans at once makes thousands of `balls` queries to MongoDB.
3. **In-memory state.** The chat limiter and the single-simulator assumption are per process.

Fix (good-to-have G1, not built): run N hub instances behind a load balancer. Elect one simulator (a leader lock) that publishes balls to Redis pub/sub, and have each hub fan out to its own sockets. Serve recent replay from a Redis ring buffer of the last few hundred balls and fall back to MongoDB for older ones. Move the rate limiter to Redis and add a CDN in front of the static client.

## Offline and notification behavior

- [Vite](frontend/vite.config.js) injects hashed build assets into [the service worker](frontend/worker.js). Navigation tries the network first, then the cached HTML shell. API responses are excluded. A timestamped public snapshot in local storage lets a returning fan read the last score offline. A first visit still needs connectivity.
- [The notifier](backend/src/services/wicketPush.js) skips non-wickets and events older than 30 seconds. It filters expired subscriptions before sending, independent of MongoDB cleanup. Push endpoints returning 404 or 410 are removed. Tapping the alert focuses or opens the match. Delivery is best effort and replay does not resend alerts.
- Speech recognition produces editable text. Sending the transcript uses the same question endpoint and grounding checks as typing.

## Operational checks

| Symptom | First check |
| --- | --- |
| UI opens but never connects | Compare the compiled API and WebSocket origins with the service URL. Verify CLIENT_URL and check the API health response after wake-up. |
| A scoreboard advances but a fan misses sequences | Ensure only one simulator writes to the database. Compare the last client cursor with the REST replay before reconnecting. |
| Commentary says Match update | Inspect commentaryStatus, viewer gating, provider availability and quota. A fallback is a deterministic description of a delivery. |
| Moderation returns 503 | Check provider configuration and cooldowns. Rejected requests are not published. |

## Not implemented

G1 (Redis scaling) and G2 (innings summary) are not implemented. The bonus features use a service worker for offline app assets and Web Push, local storage for public score snapshots, and browser speech recognition for editable questions. See the README for device requirements.
