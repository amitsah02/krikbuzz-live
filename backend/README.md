# Krikbuzz Live backend

## AI providers

Keep keys in the ignored `backend/.env` only. Never use a `VITE_` variable for credentials. Restart the single backend after editing this file. No SDK install is needed. Existing Gemini-only installations can keep their original settings. With no provider variables the server selects Gemini without a secondary. The local Gemini limit is the free 20 requests a day, so set `GEMINI_DAILY_REQUESTS` if your plan allows more.

For Groq with Gemini as an optional secondary, set the following and supply each enabled provider's API key privately.

```dotenv
AI_PROVIDER=groq
AI_FALLBACK_PROVIDER=gemini
GROQ_API_KEY=
GROQ_TIMEOUT_MS=8000
GEMINI_API_KEY=
GEMINI_MODEL=gemini-4-hydrogen
GEMINI_TIMEOUT_MS=10000
```

Use `groq` or `gemini` in `AI_MODERATION_PROVIDER`, `AI_ASK_PROVIDER` or `AI_COMMENTARY_PROVIDER` to override the primary for a feature. Leave overrides blank to inherit. If a feature's own provider is also the fallback, `AI_PROVIDER` becomes its fallback. The server prints the provider and model of each feature when it starts, so check that output after a change. Clear `AI_FALLBACK_PROVIDER` for single-provider operation. A missing key skips that provider, and an invalid fallback setting never stops the primary. A repeated provider is tried once. Only configure a secondary if it may receive the same user text or match facts. Calls may consume paid capacity depending on the account.

Groq counts requests separately for each model, so by default chat moderation and questions use `openai/gpt-oss-20b` and commentary uses `openai/gpt-oss-120b`. Commentary then cannot use up the requests chat needs. Set `GROQ_MODEL` to use one model for everything, or `GROQ_MODERATION_MODEL`, `GROQ_ASK_MODEL` and `GROQ_COMMENTARY_MODEL` for one feature. The same names with `GEMINI_` work for Gemini.

Both are [Groq production models](https://console.groq.com/docs/models) with [strict structured outputs](https://console.groq.com/docs/structured-outputs) over the [chat completions API](https://console.groq.com/docs/api-reference). The adapter uses strict mode for these two. Other model IDs require compatible JSON object support. Gemini retains its existing structured REST request. All three features validate results independently.

Each operation tries at most two distinct providers. Transport failures, timeouts, HTTP 408, 429 and 5xx switch to the fallback, and so does a provider that is still paused after such a failure. A rejection, input content block, malformed output or permanent HTTP error ends the operation. So does a local limit, because the fallback is chat's reserve. The dual-provider interactive timeout budget is 18 seconds. Without a decision, chat fails closed with 503, supported questions use verified facts and commentary shows a labelled match update.

## Commentary and Ask the Match

The asynchronous worker resumes pending balls and leaves legacy records untouched. The simulator broadcasts without waiting for AI. The worker checks the persisted checkpoint and sends up to 30 deliveries in one request. Each row has an id, the batter, the batter runs, the event type and the batting team. After a wicket, a six or runs that end an over it also has the score. A model that always sees the score puts it into every line. A request for just one ball sends its stored fields instead (batter, batter runs, extra type and count, legality and wicket flag), without the team. The model must return one line under each id, so a line cannot move to another ball.

The model writes its own sentences, so `src/services/commentaryCheck.js` checks each one against its stored delivery. It splits the line into clauses and accepts it only when every clause is known to be true for that ball, with the exact batter, team, runs and score. It refuses invented strokes, fielders, crowds and other balls, and true clauses joined so that something counts twice ("Four and four for Falcons 1"). A refused line shows the labelled template and is tried again in the spare room of a later request. Set `COMMENTARY_LOG_REFUSED=true` to see refused lines with the reason. To allow new wording, add a pattern to that file and an example to its test. A generated line records `commentaryProvider` and `commentaryModel` on the ball. Historical generated rows can lack these fields. Failed validation uses factual fallback without provider attribution.

After persistence the same match WebSocket receives an update such as

```json
{"type":"commentary","matchId":"demo","seq":42,"commentary":"Six! Falcons 1 clears the ropes. Falcons jump to 49/1.","source":"ai","provider":"groq","model":"openai/gpt-oss-120b"}
```

Merge by matchId and seq. Only ball messages advance the replay cursor. A later AI line can replace a fallback. After reconnecting, GET /api/matches/demo/balls?since=41 to refresh seq 42 onward. Use one less than the earliest unresolved sequence (or zero for all history). Read commentaryStatus pending, generated or fallback. Refresh fallback rows too if an upgrade may have been missed.

### Request budget

| Variable | Default | Purpose |
| --- | ---: | --- |
| COMMENTARY_CONCURRENCY | 2 | Maximum simultaneous batches, up to 8 |
| COMMENTARY_INTERVAL_MS | 30000 | Minimum spacing between batch starts. Larger values are capped at 55000 ms, so that every waiting ball fits in one request. This is also the longest normal wait for a line |
| COMMENTARY_WATCHED_ONLY | true | Spend commentary quota only while a WebSocket client has the match open. Set false on a plan that covers all day |
| COMMENTARY_LOG_REFUSED | false | Print each refused AI line with the reason |
| COMMENTARY_DAILY_REQUESTS | empty | Optional extra cap per database and Pacific day, including secondary calls and retries. 0 turns AI commentary off |
| AI_MODERATION_RESERVE | 5 | Daily requests that other features leave for moderation on the same model |
| AI_ASK_RESERVE | 10 | Daily requests that commentary also leaves for questions on the same model |
| GROQ_RPM / GROQ_TPM | 10 / 8000 | Local rolling minute limits for each model |
| GROQ_DAILY_REQUESTS / GROQ_DAILY_TOKENS | 100 / 200000 | Local daily limits for each model, refilled gradually |
| GEMINI_RPM / GEMINI_TPM | 60 / 100000 | Local rolling minute limits |
| GEMINI_DAILY_REQUESTS / GEMINI_DAILY_TOKENS | 20 / 1000000 | Local daily limits, Pacific time |

These are application limits. Chat moderation is counted but never refused by them, because nothing is more important. Only the provider itself can refuse it. Check [Groq organization limits](https://console.groq.com/docs/rate-limits) and [Gemini project limits](https://ai.google.dev/gemini-api/docs/rate-limits) before overriding them. Separate keys may share a quota. Counters group by provider and model. Groq gives its daily allowance back bit by bit (at 100 a day, one request every 14.4 minutes), so its counter falls with time. Gemini resets at midnight Pacific. MongoDB stores usage and provider pauses across restarts. Groq remaining-request headers can reduce local headroom. Other clients and provider reset schedules can still affect service.

Reserves apply only when features share a provider and model, as they do on Gemini or with one `GROQ_MODEL`. They protect a proportional share of tokens as well as requests. Per minute, each more important feature on the same model is left one request slot and 10% of the tokens. Minute windows are process-local. Before dispatch the server estimates 2,500 tokens per commentary attempt and 1,000 per interactive call. It adjusts the estimate when usable usage data arrives, and does not count calls that never connected or that the provider refused. These approximations cannot guarantee external capacity.

While nobody has the match open, new balls get the labelled template line at once and use no quota. When a viewer arrives, the next request also carries the most recent template lines of that match, up to 30 balls in total. The top of the feed therefore changes to AI lines within a few seconds. Every request fills its spare room this way, with template lines among the newest 60 balls, which is what the match page shows.

The worker collects an initial batch on an empty queue. On failure it can retry a batch once after backoff and request spacing. Only pending or fallback rows can change. The worker tracks active rows, reads one extra row to detect backlog and resolves overflow with labelled fallback when a new call would be premature. It respects Retry-After and Gemini retry hints. Temporary 429s without instructions pause for one minute. A Gemini daily error pauses at least until Pacific midnight, or for 15 minutes if midnight has only just passed. A Groq daily error pauses for the time Groq gives, or 24 hours without a hint. Daily exhaustion, missing credentials or a cooldown can leave deliveries as fallback. A single server owns the queue.

The console shows how many lines each AI batch produced, and names the cause when a call fails or switches provider. It never shows a key or a chat message. It shows a provider's reply only for refused commentary lines, and only when `COMMENTARY_LOG_REFUSED` is on.

At a ball every two seconds, 43,200 daily deliveries need at least 1,440 requests in full batches of 30. The free Groq allowance is 100 requests and 200,000 tokens a day per model, so it cannot sustain continuous AI commentary. It covers about 50 minutes of watched play at the default interval, or about 75 minutes at 55000 ms. See [Phase 8.6 measurements](../verification/phase-8.6.md) for usage and workload estimates.

### Live provider check

Automated tests never contact a provider. To check real keys, run `npm run smoke:ai`. It starts the app on a disposable database and tests English, Hindi and Hinglish moderation, one commentary line for every kind of delivery, and grounded questions. It takes about 80 seconds and uses about 15 real requests, so run it sparingly on a free plan.

### Public questions

POST /api/matches/demo/ask with Content-Type application/json and body

```json
{"question":"Who is the top scorer?"}
```

Example response

```json
{"answer":"Top scorer: Falcons 1 with 6 runs."}
```

Use one short English question (1–500 Unicode code points). Five valid questions per IP per rolling ten seconds. Errors include 400 for bad input, 404 for an unknown match and 429 with Retry-After for excess attempts. This in-memory limit is separate from chat.

Ask about score, wickets, innings, overs, run rate, batting and bowling teams, fours and sixes, extras, last ball, last completed over, target, runs needed, remaining balls or required rate. These refer to the current innings. Top scorers and named batter runs and balls faced use current-cycle stats. Use exact roster labels such as "How many runs did Falcons 1 score?". The simulator loops immediately, so use "Who won the previous match?" for the last completed cycle. "Who won?" concerns the active cycle.

The backend matches supported intents and builds facts at the stored lastSeq. The configured provider receives the question and a verified fact. It may select the identifier or decline. Raw AI prose is never returned. A provider error or invalid selection falls back to the locally calculated answer. Unsupported questions, predictions and configuration requests receive a local refusal. Follow-up context and arbitrary natural-language phrasing are unsupported. Do not submit private information.

See [Fan chat](CHAT.md) for moderation, posting, rate limits and reconnect history.

See [Predictions and live rankings](PREDICTIONS.md) for fan eligibility, submission, scoring and leaderboard events.

From the backend directory, run npm ci, configure .env as described in [AUTH.md](AUTH.md), then run npm start. See [MATCHES.md](MATCHES.md) for simulator and REST details. Run npm test for the isolated integration suite. On Windows, "Vitest failed to find the current suite" means the terminal opened the folder with a lowercase drive letter. Run `cd C:\` and then `cd` back to the full path starting with an uppercase `C:`.

## Public WebSocket

Connect to `ws://localhost:5000/ws?matchId=demo&since=0` on the REST server port. No token or subscription message is required. Use wss over TLS on a remote deployment. The exact path is /ws. Supply one existing matchId. The optional since value is the last processed sequence, expressed as a non-negative safe integer. It defaults to zero. A cursor ahead of the current sequence suppresses deliveries through that cursor.

In Postman select New → WebSocket, enter the URL and click Connect. Inspect incoming JSON without sending commands. Disconnect after processing a ball, wait several deliveries, then reconnect with its seq as since. Check that the first ball is the next sequence and subsequent balls remain consecutive. Try since=-1 for HTTP 400 or an unknown match for HTTP 404.

Each frame is a stored ball from the REST replay format with an additional type field equal to "ball". The server omits database IDs and the simulator's transient nextScoreboard. scoreboard is the snapshot for that delivery, including on innings and cycle boundaries. timestamp is the server-side creation time before the database write.

Save the last successfully processed sequence separately for each match. Reconnect with that cursor after an interruption. Clients should deduplicate by matchId and seq across reconnects. WebSocket writes indicate queueing, not application processing. The feed is read-only. Incoming data messages close it with 1008. Answer ping frames with pong (automatic in browsers and ws).

## Replay and limits

The server registers each subscriber before reading ball history. It reads ascending indexed batches and buffers concurrent live balls for that subscriber. It skips sequences already queued and drains the remaining buffer in order before switching to live mode in the same synchronous step. A gap or overloaded client triggers 1013. Reconnect using the last processed cursor. Replay errors close with 1011 and shutdown uses 1001. No overall history limit applies.

| Environment variable | Default | Meaning |
| --- | ---: | --- |
| WS_MAX_CLIENTS | 500 | Connected plus pending upgrades. Excess receives HTTP 503 |
| WS_REPLAY_BATCH | 100 | Maximum documents per query |
| WS_MAX_PENDING | 1000 | Live balls buffered per replaying client |
| WS_MAX_BUFFER_BYTES | 1048576 | Socket backlog including next frame |
| WS_HEARTBEAT_MS | 30000 | Ping interval. Missing pong by next check terminates the socket |

Use positive integers. One process hosts the simulator and hub. Each live ball is encoded once and routed only to its match group. For future non-ball messages use hub.broadcast(matchId, event) on the object returned by attachHub. These messages do not advance replay cursors.

## 50-client load test

With the simulator running, open another terminal in backend and run either command.

```sh
npm run load:ws
npm run load:ws -- "ws://127.0.0.1:5000/ws?matchId=demo"
```

Supply a running match with its REST /api/matches endpoint available on the same host and port. The script replaces since with a REST checkpoint, warms up all 50 connections, then takes a fresh checkpoint. It times the next ten sequences across all peers. It checks exact sequence continuity, reports minimum, mean, nearest-rank p95 and maximum milliseconds, then disconnects ten peers for at least three deliveries and checks recovery plus continued delivery. Warm-up and reconnect traffic are excluded from latency. Failed checks, unexpected disconnects, negative latency, latency above 1000 ms or a 90-second stage timeout result in a nonzero exit.

Latency runs from the server's ball timestamp through persistence, fan-out and receipt. Synchronize remote clocks before testing. Clock skew can bias results in either direction. Loopback runs measure local performance only.
