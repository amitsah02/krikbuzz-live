import Prediction from "../models/Prediction.js";
import Ball from "../models/Ball.js";
import { buckets, scorePrediction } from "../engine/predictions.js";
import { matchEvents } from "../simulator/demo.js";

export async function leaderboard(matchId) {
    const rows = await Prediction.aggregate([
        { $match: { matchId, status: "scored" } },
        { $group: {
            _id: "$userId", totalPoints: { $sum: "$points" },
            totalScoredPredictions: { $sum: 1 },
            correctPredictions: { $sum: { $cond: [{ $eq: ["$points", 10] }, 1, 0] } }
        } },
        { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user",
            pipeline: [{ $project: { name: 1 } }] } },
        { $sort: { totalPoints: -1, correctPredictions: -1, _id: 1 } },
        { $project: { _id: 0, userId: "$_id", totalPoints: 1, totalScoredPredictions: 1,
            correctPredictions: 1, name: { $ifNull: [{ $first: "$user.name" }, "Deleted fan"] } } }
    ]);
    return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

async function settleOver(key) {
    const { matchId, matchCycle, innings, over } = key;
    const pending = { ...key, status: "pending" };
    const end = await Ball.findOne({ matchId, matchCycle, innings, inningsComplete: true }, "over").lean();
    const balls = await Ball.find(key, "totalRuns overComplete").lean();
    const actualRuns = balls.reduce((sum, ball) => sum + ball.totalRuns, 0);
    const scoredAt = new Date();

    if (balls.some(ball => ball.overComplete)) {
        // Conditional assignments let a retry finish a partially applied batch.
        const result = await Prediction.bulkWrite(buckets.map(bucket => ({
            updateMany: {
                filter: { ...pending, bucket },
                update: { $set: { status: "scored", actualRuns, scoredAt, points: scorePrediction(bucket, actualRuns) } }
            }
        })));
        return result.modifiedCount;
    }
    if (end && end.over <= over) {
        const result = await Prediction.updateMany(pending, {
            $set: { status: "void", actualRuns: balls.length ? actualRuns : null, points: 0, scoredAt }
        });
        return result.modifiedCount;
    }
    return 0;
}

export async function settlePending(matchId, broadcast) {
    const filter = { status: "pending" };
    if (matchId) filter.matchId = matchId;
    const groups = await Prediction.aggregate([
        { $match: filter },
        { $group: { _id: { matchId: "$matchId", matchCycle: "$matchCycle", innings: "$innings", over: "$over" } } }
    ]);
    const changed = new Set();
    for (const { _id: key } of groups) {
        if (await settleOver(key)) changed.add(key.matchId);
    }
    for (const id of changed) {
        if (broadcast) broadcast(id, { type: "leaderboard", leaderboard: await leaderboard(id) });
    }
}

export async function startSettlement(hub) {
    await Prediction.init();
    await settlePending();
    let tail = Promise.resolve();
    function schedule(ball) {
        tail = tail.then(() => settlePending(ball.matchId, hub.broadcast))
            .catch(() => console.error("Settlement failed. Pending predictions retry at the next boundary."));
    }
    function onInningsEnd(ball) {
        if (!ball.overComplete) schedule(ball);
    }
    matchEvents.on("overComplete", schedule);
    matchEvents.on("inningsComplete", onInningsEnd);
    return async () => {
        matchEvents.off("overComplete", schedule);
        matchEvents.off("inningsComplete", onInningsEnd);
        await tail;
    };
}
