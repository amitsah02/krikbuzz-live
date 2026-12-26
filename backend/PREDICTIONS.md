# Predictions and live rankings

Use a fan Bearer token for all prediction routes, including history. Administrators cannot predict or view fan history. Overs use the delivery's one-based number (1–20), innings are 1 or 2, and match cycles start at 1. Scoreboard overs such as "4.0" mean four completed overs.

## Check eligibility

GET /api/matches/demo/predictions returns the current state and the authenticated fan's existing prediction for the target, if any. For example, after the first delivery of over four the response can be

```json
{
  "matchCycle": 1,
  "innings": 1,
  "currentOver": 4,
  "currentOverLocked": true,
  "target": { "matchCycle": 1, "innings": 1, "over": 5 },
  "open": true,
  "prediction": null
}
```

The target is the earliest unstarted over. Before a delivery has been bowled in the current over, that over is eligible. Even a wide or no-ball locks it. Once over 20 begins, the next target is the first over of the following innings, including the next cycle after innings two. An early finish immediately changes the target to the new opener. On initial startup or an unexpected early finish, the opener is available until the next delivery (normally about two seconds, potentially shorter with manual simulation). No pause is inserted. Refresh eligibility after deliveries, reconnects and conflicts.

## Submit

POST /api/matches/demo/predictions with Content-Type application/json and Authorization Bearer followed by the fan JWT. Copy innings and over from target.

```json
{ "innings": 1, "over": 5, "bucket": "6-10" }
```

A successful 201 response wraps the saved document in prediction. It contains _id, userId, matchId, matchCycle, innings, over, bucket, status, actualRuns, points, scoredAt, createdAt and updatedAt. New entries start pending with zero points and null actualRuns and scoredAt. Repeating GET before the target starts returns that prediction and open false. Entries cannot be edited. Identity, cycle and scoring fields are server-controlled.

Malformed input returns 400, missing or invalid authentication 401, non-fans 403, unknown matches 404, and duplicate or ineligible targets 409. Submission and delivery share the simulator queue. The database unique index guards against duplicate entries. This assumes one server process.

## Personal prediction history

GET /api/matches/demo/predictions/history returns `{ "predictions": [...] }` for the authenticated fan and that match only. Each entry is the saved prediction document, including its current status, points and timestamps. Results are sorted by `createdAt` descending (newest first), then `_id` descending to break timestamp ties. The optional `limit` query parameter defaults to 20 and accepts decimal integers from 1 to 100; invalid values return 400. The endpoint never returns another fan's predictions. Missing or invalid authentication returns 401, non-fans 403, and unknown matches 404. A known match with no entries returns an empty array.

## Scoring and recovery

Use buckets 0-5, 6-10 or 11+. Exact hits earn 10, adjacent buckets 3, opposite extremes 0. Settlement sums persisted totalRuns including extras. Six legal balls qualify even when the last ball ends the innings. A partial final over or a predicted over that never begins becomes void with zero points. Partial totals are retained, unplayed totals are null. scoredAt records resolution time.

An independent queue processes over and innings boundaries after the ball event. Startup checks pending entries across all matches. Later boundaries retry pending entries for their match. Updates only affect pending records. Rankings sum stored results, so retries cannot award points twice.

## Leaderboard

GET /api/matches/demo/leaderboard is public. An unknown match returns 404. The empty response is {"leaderboard":[]}. Rankings include all scored predictions across cycles for this match. Sort by total points descending, exact hits descending, then ascending user ID. Ranks are sequential. A deleted account retains its points under Deleted fan.

After settlement changes entries, subscribers to that match receive a snapshot like

```json
{
  "type": "leaderboard",
  "matchId": "demo",
  "leaderboard": [
    { "rank": 1, "userId": "6b2e0cdaf5a4951613a09da2", "name": "Load fan",
      "totalPoints": 13, "totalScoredPredictions": 2, "correctPredictions": 1 }
  ]
}
```

REST returns the same leaderboard array without the event envelope fields. These notifications do not advance the ball cursor and are not replayed. Fetch the current rankings via REST after reconnecting.
