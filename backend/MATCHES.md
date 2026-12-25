# Live demo match

Run npm start from backend with the database and secret configured as described in AUTH.md. BALL_INTERVAL_MS defaults to 2000 and accepts integers from 1 through 3000. Use 2000 for normal operation. NODE_ENV=test disables automatic scheduling in server.js. Run npm test for isolated tests.

## REST

- GET /api/matches returns { "matches": [...] } with teams, current scoreboard, per-player stats, lastSeq and timestamps.
- GET /api/matches/demo/balls?since=42 returns { "balls": [...] } in ascending sequence order starting after 42. Omit since for all deliveries. Invalid cursors return 400. Unknown matches return 404. Large replays are loaded into memory, so retain the last received seq.
- POST /api/matches/demo/simulate needs Authorization: Bearer <admin JWT>. Send no body. The server picks the outcome and returns 201 with { "ball": ... } using the replay record format. Missing or invalid authentication returns 401, fans receive 403 and an unknown match returns 404. This changes the live score.

An actual 201 response from the isolated manual match fixture follows.

```json
{
  "ball": {
    "matchId": "manual", "seq": 1, "matchCycle": 1, "innings": 1,
    "over": 1, "ballNumber": 1, "batsman": "Falcons 1", "bowler": "Tigers 7",
    "batterRuns": 1, "extras": 0, "extraType": null, "totalRuns": 1,
    "isLegal": true, "isWicket": false, "dismissal": null,
    "scoreboard": {
      "matchCycle": 1, "innings": 1, "status": "live",
      "battingTeam": "Falcons", "bowlingTeam": "Tigers",
      "totalRuns": 1, "wickets": 0, "legalBalls": 1, "overs": "0.1",
      "runRate": 6, "target": null,
      "striker": "Falcons 2", "nonStriker": "Falcons 1", "bowler": "Tigers 7"
    },
    "overComplete": false, "inningsComplete": false, "matchComplete": false,
    "commentary": "", "timestamp": "2026-12-25T05:51:33.747Z"
  }
}
```

## Rules

The Falcons bat first every cycle. Each team has eleven distinct player labels. The final five rotate as bowlers. Overs and ballNumber on deliveries start at one. Illegal deliveries repeat the pending legal ball number. Scoreboard overs count completed overs and legal balls in the current over.

Wides and no-balls carry one penalty run. The engine accepts additional batter runs on no-balls. Random extras are penalty-only. Wides do not count as balls faced. Wickets are bowled on legal dots only. No free hits, byes, run-outs, rain adjustments or tie breakers are simulated. A tie starts another cycle. Player stats cover the current cycle. Earlier scorecards can be reconstructed from stored deliveries.

## Persistence and events

Run one simulator process per database. One promise queue serializes timer ticks and admin requests. Slow ticks are skipped while the previous tick is pending. Database outages can delay the feed. Shutdown stops scheduling and drains active work.

The unique (matchId, seq) index supports replay and prevents duplicate sequence numbers. A delivery is inserted first. The Match checkpoint advances only if lastSeq is the expected predecessor. At demo startup and before generating a delivery, any stored balls ahead of the checkpoint are scored again in order. A missing sequence halts progress. Replay can briefly lead the scoreboard. A failed HTTP response may still leave a stored delivery, so check replay before retrying a manual request.

Subscribe to matchEvents from src/simulator/demo.js. After checkpointing, ball fires first, followed by applicable overComplete, inningsComplete and matchComplete events. Each carries the ball event with type "ball", final delivery scoreboard and nextScoreboard for the live view. Use the over boundary for future prediction windows and the ball event for asynchronous commentary. Keep listeners short. Events are process-local and best effort. Deduplicate by matchId and seq and use replay to fill gaps.
