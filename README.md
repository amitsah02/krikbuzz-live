# Krikbuzz Live

A real-time cricket match centre with a persistent Express/MongoDB simulator and a React + Vite frontend.

## Run locally

1. In `backend/`, run `npm ci`. Configure an ignored `backend/.env` from `backend/.env.example` with MongoDB `MONGO_URI`, a secret of at least 32 bytes in `JWT_SECRET`, and `CLIENT_URL=http://localhost:5173`. Configure [Groq or Gemini](backend/README.md#ai-providers) for moderated chat, commentary and grounded questions. Run `npm start` with a single simulator.
2. In `frontend/`, run `npm ci`. The public frontend defaults to backend `http://localhost:5000` and WebSocket `ws://localhost:5000`; set `VITE_API_URL` and `VITE_WS_URL` in a local `.env` if different. Run `npm run dev` and open `http://localhost:5173`.

See [frontend documentation](frontend/README.md) for pages, architecture, testing, session storage and reconnect behavior. See [backend documentation](backend/README.md) for API contracts and the simulator, plus [predictions](backend/PREDICTIONS.md), [chat](backend/CHAT.md), [matches](backend/MATCHES.md) and [auth](backend/AUTH.md).

No backend secrets should appear in frontend environment variables. The frontend consumes live data and does not fabricate cricket scores or chat results.
