# Fan chat

Configure the ignored backend .env file using [AI providers](README.md#ai-providers). Choose Groq or Gemini, optionally set AI_MODERATION_PROVIDER and restart the server. Missing credentials leave chat reads and cricket scores available.

## Post a message

Send POST /api/matches/demo/chat with a fan Bearer token, Content-Type application/json and the following body.

```json
{"text":"What a brilliant six!"}
```

The server trims the text and accepts 1 to 300 Unicode code points. Identity and display name come from the authenticated account. Each valid attempt reserves one of five slots per user across matches for ten seconds, including rejected messages and provider failures. HTTP 429 includes Retry-After in seconds. Restart clears this in-memory limit. Multiple instances would need a shared atomic store such as Redis.

The backend sends trimmed text separately from moderation instructions. The configured secondary can receive the same text on eligible failures. Do not include private information in public messages. Only a strictly validated safe decision allows a write. A blocked decision returns 422 and ends moderation. If the configured providers cannot return a decision, the response is 503. Other errors include 400 for invalid text, 401 for missing or invalid login, 403 for non-fans and 404 for unknown matches.

HTTP 201 returns a message object with _id, matchId, userId, name, text and createdAt. The stored name is a snapshot. Treat names and text as plain strings when rendering. Use React text interpolation or textContent and avoid HTML insertion.

## Read and reconnect

The server treats an explicit Gemini block of the message itself (SAFETY, PROHIBITED_CONTENT or BLOCKLIST) as a rejection (422). A blocked model output without an input classification, invalid decision or unresolved provider outage yields 503. Local submission throttling yields 429. Check the backend console for the sanitized failure category. No unapproved message is persisted or sent over WebSocket. The sender's display name is shown beside the message but is not moderated.

GET /api/matches/demo/chat is public. It returns {"messages":[]} when empty. Messages are the latest 50 in chronological order. Use ?limit=20 for a custom page size from 1 through 100. To get older messages use ?limit=20&before=MESSAGE_ID with the oldest ID already displayed. The cursor must belong to the same match. Pages use creation time then ID for stable ordering.

Connect to ws://localhost:5000/ws?matchId=demo&since=0 before submitting. Every matching subscriber, including the sender, receives {"type":"chat","matchId":"demo","message":{...}} after persistence. Deduplicate REST and live messages by message._id. Chat has no ball sequence. On reconnect subscribe first, fetch recent history and merge by ID. Use the last processed ball sequence for since.

## Verification

Run npm test for mocked Groq and Gemini responses with real disposable database and WebSocket integration tests. Run npm run smoke:ai for a limited check against the real provider in English, Hindi and Hinglish. Use npm run load:ws against a running server for the standard ball latency test. The script only subscribes to balls and reads match state. A running commentary worker and manual chat submissions can consume provider quota.
