# Krikbuzz Live backend

From the backend directory, run npm ci, configure .env as described in [AUTH.md](AUTH.md), then run npm start. See [MATCHES.md](MATCHES.md) for simulator and REST details. Run npm test for the isolated integration suite.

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
