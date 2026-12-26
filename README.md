# Krikbuzz Live

[Open the match centre](https://krikbuzz-live-j47n.onrender.com/matches/demo) · [All matches](https://krikbuzz-live-j47n.onrender.com/) · [API health](https://krikbuzz-live-api-9ajb.onrender.com/api/health) · [Architecture](ARCHITECTURE.md)

Follow a simulated T20 between Falcons and Tigers. Each delivery changes the scoreboard, adds a commentary row and moves the next-over prediction window. The public match ID is `demo`. Upcoming fixtures and completed results on the homepage are illustrative.

## Try it in two minutes

1. Open the match in two tabs. Both receive the same numbered deliveries. Disconnect one tab for a few balls and reconnect to see ordered replay.
2. Create a fan account, pick **0–5**, **6–10** or **11+** for the next eligible over, then check prediction history. An exact pick earns 10 points, an adjacent bucket earns 3. The first delivery locks the over, including a wide or no-ball.
3. Ask “Who is the top scorer?” and then “What is tomorrow’s weather?” The first uses stored statistics. The second should be refused. On a supported browser, select **Ask by voice**, review the English transcript and send it. Speech processing depends on the browser and may use its online service.
4. On a supported device, sign in and select **Wicket alerts · 30 min**. Approve notifications to receive Web Push with the match tab closed. Stop them from the same control. Alerts expire after 30 minutes, even if you sign out. One active device per account. Push delivery depends on the browser and OS.
5. Load the production build online once and wait for a score. Install the app if offered, go offline and reopen it. The saved public scorecard shows its timestamp. Account data, chat and authenticated API responses are excluded from the offline cache.

## How it works

React and Vite render the match centre. Express and the native `ws` hub share one HTTP server. MongoDB stores delivery sequences, scoreboard checkpoints, users, predictions and chat. The simulator normally produces a ball every two seconds. The sequence continues across innings, match cycles and restarts.

Clients reconnect with the last contiguous sequence they processed. The hub buffers new balls during the database replay, then drains the buffer in order. Chat, leaderboard and commentary events do not move the ball cursor.

Groq or Gemini moderates chat, selects verified match facts for answers and writes batched commentary. The server validates commentary against delivery data. Quotas limit continuous AI coverage. By default, commentary generation runs while fans are watching. Pending and fallback lines are labelled separately. Failed moderation returns 503, abusive chat returns 422, and the sixth attempt within ten seconds returns 429.

## Local setup

Use Node.js 24, npm and a separate development MongoDB database. Run one simulator per database. Sharing a database between local and hosted servers can produce sequence gaps because broadcasts are local to each process.

From the repository root, in PowerShell:

```powershell
cd backend
npm ci
Copy-Item .env.example .env
```

For a fresh checkout only, set these values in the ignored backend environment file before starting:

| Variable | Value |
| --- | --- |
| MONGO_URI | Development MongoDB URI including a database name, e.g. mongodb://127.0.0.1:27017/krikbuzz_dev |
| JWT_SECRET | Random secret of at least 32 bytes |
| CLIENT_URL | http://localhost:5173 |
| AI_PROVIDER | groq or gemini |
| GROQ_API_KEY or GEMINI_API_KEY | Server-side key for the selected provider |

Run `npm start` in backend. In another terminal from the root:

```powershell
cd frontend
npm ci
npm run dev
```

The dev server proxies /api and /ws. For a production-like local check, set CLIENT_URL to http://localhost:4173, restart the backend and run `npm run build` followed by `npm run preview`. The service worker registers only in production builds. MongoDB persists a dedicated VAPID signing pair on first use. Restrict database access and protect backups.

## API quick reference

Use the [backend origin](https://krikbuzz-live-api-9ajb.onrender.com). Send JSON and use `Authorization: Bearer <token>` for protected actions.

| Method | Path | Access |
| --- | --- | --- |
| GET | /api/health, /api/matches | Public |
| POST | /api/auth/signup, /api/auth/login | Public |
| GET | /api/matches/demo/balls?since=42 | Public, strictly after 42 |
| WebSocket | wss://krikbuzz-live-api-9ajb.onrender.com/ws?matchId=demo&since=42 | Public |
| GET, POST | /api/matches/demo/predictions | Fan |
| GET | /api/matches/demo/predictions/history | Own history |
| GET | /api/matches/demo/leaderboard | Public |
| GET, POST | /api/matches/demo/chat | Public read, fan write |
| POST | /api/matches/demo/ask | Public |
| GET, PUT, DELETE | /api/matches/demo/push | Signed-in key lookup, subscription and cancellation |
| POST | /api/matches/demo/simulate | Admin |

[Backend setup](backend/README.md) · [Frontend](frontend/README.md) · [Scoring](backend/MATCHES.md) · [Predictions](backend/PREDICTIONS.md) · [Chat](backend/CHAT.md) · [Authentication](backend/AUTH.md)

## Verification and deployment

- Backend: `npm test` uses isolated MongoDB instances. Set MONGOMS_SYSTEM_BINARY to a compatible mongod if automatic download is unavailable. Run `npm run load:ws -- "ws://localhost:5000/ws?matchId=demo"` for 50 clients, ten deliveries each and ten reconnects. Use synchronized clocks for remote latency measurements.
- Frontend: `npm test`, `npm run lint`, `npm run build`. Voice and push tests simulate browser/provider APIs. Real device delivery needs a permission-enabled browser.
- Render backend: root backend, build `npm ci`, start `npm start`, one instance, health path /api/health. Set CLIENT_URL to the exact frontend origin. Sleeping instances interrupt simulation.
- Render static site: root frontend, build `npm ci && npm run build`, publish dist. Rewrite /* to /index.html for browser routes. Set VITE_API_URL and VITE_WS_URL to the backend HTTPS and WSS origins before building. Keep all credentials on the server.

In one production run before the bonus features, all 500 receipts arrived within one second (p95 201 ms, max 202 ms) and ten reconnecting clients recovered 30 missed deliveries. This is a single measured run, not an uptime guarantee.

## Reviewer accounts and AI usage log

Create a fan through signup. To test admin-only simulation locally, set ADMIN_NAME, ADMIN_EMAIL and a unique ADMIN_PASSWORD in the backend environment, then run `npm run create-admin`. Keep admin credentials private. If you used example credentials from an earlier revision, change them before sharing access.

ChatGPT helped plan the phases and troubleshoot deployment. Codex assisted with backend implementation, tests, integration review and the bonus features. Claude Code assisted with the React frontend, prediction history and browser testing. The deployed product uses configurable LLM providers for commentary, question handling and moderation as described above.

The hub runs on a single instance. Redis scaling (G1) and the optional innings summary (G2) are outside this release.
