import { EventEmitter } from "node:events";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { demoMatch, scoreDelivery } from "../engine/cricket.js";

export const matchEvents = new EventEmitter({ captureRejections: true });
matchEvents.on("error", () => console.error("Match listener failed"));

function publish(ball, next) {
    const event = { type: "ball", ...ball, nextScoreboard: next.scoreboard };
    for (const name of ["ball", "overComplete", "inningsComplete", "matchComplete"]) {
        if (name !== "ball" && !ball[name]) continue;
        try {
            matchEvents.emit(name, event);
        } catch {
            console.error("Match listener failed");
        }
    }
}

function randomDelivery() {
    const roll = Math.random();
    if (roll < 0.04) return { extraType: "wide" };
    if (roll < 0.06) return { extraType: "noBall" };
    if (roll < 0.11) return { isWicket: true };
    const runs = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 4, 4, 6];
    return { batterRuns: runs[Math.floor(Math.random() * runs.length)] };
}

let tail = Promise.resolve();
function serialize(work) {
    const result = tail.then(work);
    tail = result.catch(() => {});
    return result;
}

async function checkpoint(ball, next) {
    const result = await Match.updateOne(
        { matchId: ball.matchId, lastSeq: ball.seq - 1 },
        { $set: { lastSeq: next.lastSeq, scoreboard: next.scoreboard, stats: next.stats } }
    );
    if (!result.matchedCount) throw new Error("Scoreboard sequence conflict");
    publish(ball, next);
}

async function resume(matchId) {
    let match = await Match.findOne({ matchId }).lean();
    if (!match) return null;

    // A crash between insert and checkpoint leaves a durable delivery to replay.
    const pending = Ball.find({ matchId, seq: { $gt: match.lastSeq } }, "-_id").sort({ seq: 1 }).lean();
    for await (const ball of pending) {
        if (ball.seq !== match.lastSeq + 1) throw new Error("Missing delivery");
        const { next } = scoreDelivery(match, ball);
        await checkpoint(ball, next);
        match = next;
    }
    return match;
}

export function initializeDemo() {
    return serialize(async () => {
        await Promise.all([Match.init(), Ball.init()]);
        await Match.updateOne({ matchId: "demo" }, { $setOnInsert: demoMatch() }, { upsert: true });
        return resume("demo");
    });
}

export function withMatch(matchId, work) {
    return serialize(async () => work(await resume(matchId)));
}

export function deliver(matchId, input) {
    return serialize(async () => {
        const match = await resume(matchId);
        if (!match) return null;
        const { ball, next } = scoreDelivery(match, input ?? randomDelivery());
        const saved = await Ball.create(ball);
        const stored = { ...ball, timestamp: saved.timestamp, commentaryStatus: saved.commentaryStatus };
        await checkpoint(stored, next);
        return stored;
    });
}

let timer;
let busy = false;

export function startSimulator(interval = Number(process.env.BALL_INTERVAL_MS ?? 2000)) {
    if (timer) return;
    if (!Number.isInteger(interval) || interval < 1 || interval > 3000) {
        throw new Error("BALL_INTERVAL_MS must be between 1 and 3000");
    }
    timer = setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
            await deliver("demo");
        } catch {
            console.error("Demo delivery failed. Retrying next tick.");
        } finally {
            busy = false;
        }
    }, interval);
}

export function stopSimulator() {
    clearInterval(timer);
    timer = undefined;
    return tail;
}
