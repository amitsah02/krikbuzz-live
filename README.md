# Krikbuzz Live

A real-time cricket match centre with a persistent Express/MongoDB simulator and a React + Vite frontend.

- **Live app:** `<add your deployed frontend URL>`
- **API / WebSocket:** `<add your deployed backend URL>` (`/api/health`, `/ws`)
- Design and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md)

## Run locally

1. In `backend/`, run `npm ci`. Configure an ignored `backend/.env` from `backend/.env.example` with MongoDB `MONGO_URI`, a secret of at least 32 bytes in `JWT_SECRET`, and `CLIENT_URL=http://localhost:5173`. Configure [Groq or Gemini](backend/README.md#ai-providers) for moderated chat, commentary and grounded questions. Run `npm start` with a single simulator.
2. In `frontend/`, run `npm ci`. The public frontend defaults to backend `http://localhost:5000` and WebSocket `ws://localhost:5000`; set `VITE_API_URL` and `VITE_WS_URL` in a local `.env` if different. Run `npm run dev` and open `http://localhost:5173`.

Run the tests with `npm test` in `backend/` and in `frontend/`.

## Test logins

| Role | Email | Password | How it is created |
|---|---|---|---|
| Admin | `admin@krikbuzz.test` | `Admin@12345` | `npm run create-admin` with `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` set |
| Fan | `fan@krikbuzz.test` | `Fan@12345` | Sign up in the app, or `POST /api/auth/signup` |

The always-live match has the id `demo`. It emits a ball every 2 seconds (`BALL_INTERVAL_MS`, 1 to 3000 ms) and loops forever.

## Feature status

| ID | Requirement | Status |
|---|---|---|
| M1 | Auth and roles (fan and admin, enforced on the server) | Done |
| M2 | Live feed: sequenced balls, scoreboard with legal-ball overs and run rate | Done |
| M3 | Realtime WebSocket fan-out, reconnect with `since` replays missed balls in order | Done, with a 50-client load script (`npm run load:ws`) |
| M4 | Predictions: locked when the over starts, one per fan per over, scored 10 and 3, live leaderboard | Done |
| M5 | Fan chat: realtime, 5 messages per 10 s, AI moderation returns 422 | Done |
| M6 | AI: one-line commentary per ball, and "Ask the match" grounded in stored data | Done |
| M7 | Product quality: responsive UI, loading, empty and error states, keyboard and screen-reader basics | Done |
| G1 | Scale the hub across 2 instances with Redis pub/sub | Not built (design in [ARCHITECTURE.md](ARCHITECTURE.md)) |
| G2 | AI innings summary with 3 highlights | Not built |
| Bonus | Push notifications, offline PWA, voice "Ask the match" | Not built |

## API contract

`GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/matches`, `GET /api/matches/:id/balls?since=`, `WS /ws?matchId=&since=`, `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/chat`, `POST /api/matches/:id/ask`, and `POST /api/matches/:id/simulate` (admin only). See the [backend documentation](backend/README.md) for request and response shapes.

## AI usage log

**AI in the product** (server side, keys never reach the browser): Groq (primary) and Gemini (fallback), selected with `AI_PROVIDER` and `AI_FALLBACK_PROVIDER`.

| Feature | What the model does | Guardrail |
|---|---|---|
| Commentary | Writes one line per ball from that ball's stored data | Background worker, never blocks the feed, deterministic fallback line |
| Ask the match | Chooses which verified fact answers the question | Cannot write numbers, refuses unsupported or injection questions |
| Chat moderation | Classifies each message as allowed or blocked | Fails closed (503) if the provider is down |

**AI used to build this project:** `<list the tools and what you used them for, for example "Claude: scaffolding tests and docs, reviewed and edited by me">`

## Documentation

See [frontend documentation](frontend/README.md) for pages, architecture, testing, session storage and reconnect behavior. See [backend documentation](backend/README.md) for API contracts and the simulator, plus [predictions](backend/PREDICTIONS.md), [chat](backend/CHAT.md), [matches](backend/MATCHES.md) and [auth](backend/AUTH.md).

No backend secrets should appear in frontend environment variables. The frontend consumes live data and does not fabricate cricket scores or chat results.
