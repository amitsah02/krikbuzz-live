import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import CommentaryBudget from "../models/CommentaryBudget.js";
import { failureReason, hasProvider } from "./aiProvider.js";
import { AiError, pacificDay } from "./providerHttp.js";
import { matchEvents } from "../simulator/demo.js";
import { deliveryLines, generateBatch } from "./commentary.js";

// Enough for the longest allowed interval (55 seconds) at one ball every two seconds, with a little to spare.
const batchSize = 30;
// The match page shows this many balls.
const feedLength = 60;

function setting(name, fallback, max) {
    const value = Number(process.env[name]);
    return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}

// Optional extra cap. Empty means the provider limits in aiQuota.js decide. 0 turns AI commentary off.
function dailyCap() {
    const text = process.env.COMMENTARY_DAILY_REQUESTS?.trim();
    if (!text) return Infinity;
    return /^\d+$/.test(text) ? Number(text) : 0;
}

export function startCommentary(hub, generate, isWatched = () => true) {
    const concurrency = setting("COMMENTARY_CONCURRENCY", 2, 8);
    const interval = setting("COMMENTARY_INTERVAL_MS", 30000, 55000);
    const budget = dailyCap();
    const active = new Set();
    const tasks = new Set();
    let stopped = false;
    let reading = false;
    let nextRequest = 0;
    let cooldown = 0;
    let failures = 0;
    let exhaustedDay;

    async function claimAttempt() {
        if (budget === Infinity) return !stopped;
        const today = pacificDay.format(Date.now());
        if (stopped || exhaustedDay === today) return false;
        await CommentaryBudget.updateOne({ _id: today }, { $setOnInsert: { requests: 0 } }, { upsert: true });
        const entry = await CommentaryBudget.findOneAndUpdate({ _id: today, requests: { $lt: budget } },
            { $inc: { requests: 1 } }, { returnDocument: "after" });
        if (!entry || entry.requests >= budget) exhaustedDay = today;
        return !stopped && !!entry;
    }

    async function processBatch(balls, useAI) {
        let lines = [];
        let retryAt;
        let provider, model;
        if (useAI) {
            try {
                if (generate) {
                    if (await claimAttempt()) lines = await generate(balls);
                } else {
                    ({ lines, provider, model } = await generateBatch(balls, claimAttempt));
                }
                const accepted = lines.filter(Boolean).length;
                if (!accepted) throw new AiError("no usable line in the reply");
                failures = 0;
                if (provider) console.log(`AI commentary: ${provider} ${model} wrote ${accepted} of ${balls.length} lines`);
            } catch (error) {
                // Resolve these deliveries immediately. Probe again on a later batch.
                failures = Math.min(failures + 1, 6);
                console.warn("AI commentary: using template lines,", failureReason(error));
                const backoff = Math.min(60000, 1000 * 2 ** failures);
                cooldown = Math.max(Date.now() + backoff, error.retryAt || 0);
                if (!error.daily && exhaustedDay !== pacificDay.format(Date.now())) {
                    retryAt = new Date(Math.max(cooldown, nextRequest));
                }
            }
        }
        // These already show a template line and got nothing better this time.
        const unchanged = balls.filter((ball, i) => ball.commentaryStatus === "fallback" && !lines[i]);
        if (unchanged.length) {
            await Ball.updateMany({ _id: { $in: unchanged.map(ball => ball._id) } }, { $unset: { retryCommentaryAt: 1 } });
        }
        for (const [i, ball] of balls.entries()) {
            if (unchanged.includes(ball)) continue;
            const { matchId, seq } = ball;
            const commentary = lines[i] || deliveryLines(ball)[0];
            const source = lines[i] ? "ai" : "fallback";
            const retry = ball.commentaryStatus === "fallback";
            const update = { $set: { commentary, commentaryStatus: lines[i] ? "generated" : "fallback" } };
            const metadata = lines[i] && provider ? { provider, model } : {};
            if (metadata.provider) Object.assign(update.$set, { commentaryProvider: provider, commentaryModel: model });
            if (retryAt && !retry) update.$set.retryCommentaryAt = retryAt;
            else update.$unset = { retryCommentaryAt: 1 };
            const saved = await Ball.updateOne({ matchId, seq, commentaryStatus: ball.commentaryStatus }, update);
            if (saved.modifiedCount) hub.broadcast(matchId, { type: "commentary", seq, commentary, source, ...metadata });
        }
    }

    function run(balls, useAI) {
        for (const ball of balls) active.add(ball._id.toString());
        const task = processBatch(balls, useAI)
            .catch(() => console.error("Commentary storage or broadcast failed. Check REST replay."))
            .finally(() => {
                for (const ball of balls) active.delete(ball._id.toString());
                tasks.delete(task);
            });
        tasks.add(task);
    }

    // One ball uses up a daily request just like thirty do, so fill the spare room with template
    // lines that are still on the page. Replacing older ones would only cost tokens.
    function recentTemplates(balls, { matchId, lastSeq }) {
        return Ball.find({ matchId, commentaryStatus: "fallback", seq: { $gt: lastSeq - feedLength },
            _id: { $nin: [...active, ...balls.map(ball => ball._id)] } })
            .sort({ _id: -1 }).limit(batchSize - balls.length).lean();
    }

    async function pump() {
        if (stopped || reading || tasks.size >= concurrency) return;
        reading = true;
        try {
            // MongoDB is the queue. Only a bounded batch and in-flight IDs live in memory.
            const exclude = { $nin: [...active] };
            const rows = await Ball.find({ commentaryStatus: "pending", _id: exclude })
                .sort({ _id: 1 }).limit(batchSize + 1).lean();
            const overflow = rows.length > batchSize;
            if (overflow) rows.pop();
            if (rows.length < batchSize) {
                const retries = await Ball.find({ retryCommentaryAt: { $lte: new Date() }, _id: exclude })
                    .sort({ retryCommentaryAt: 1 }).limit(batchSize - rows.length).lean();
                rows.push(...retries);
            }
            if (!rows.length || stopped) {
                // Start an empty queue with a full collection window. A restart
                // with existing work can dispatch the first pending batch now.
                if (!nextRequest) nextRequest = Date.now() + interval;
                return;
            }
            const matches = await Match.find({ matchId: { $in: rows.map(b => b.matchId) } }, "matchId lastSeq").lean();
            const balls = rows.filter(b => matches.some(m => m.matchId === b.matchId && m.lastSeq >= b.seq));
            if (!balls.length || stopped) return;
            // Nobody has this match open, so save the daily quota. When a viewer
            // arrives, recentTemplates gives the latest of these an AI line.
            const unwatched = balls.filter(ball => !isWatched(ball.matchId));
            if (unwatched.length) return run(unwatched, false);

            const now = Date.now();
            const available = (generate || hasProvider("commentary")) && now >= cooldown && exhaustedDay !== pacificDay.format(now);
            if (available && now < nextRequest && !overflow) return;
            const useAI = available && now >= nextRequest;
            if (useAI) {
                nextRequest = now + interval;
                const match = matches.find(found => found.matchId === balls[0].matchId);
                if (balls.length < batchSize) balls.push(...await recentTemplates(balls, match));
            }
            if (!stopped) run(balls, useAI);
        } catch {
            console.error("Commentary queue unavailable. Will retry.");
        } finally {
            reading = false;
        }
    }

    matchEvents.on("ball", pump);
    const timer = setInterval(pump, Math.min(interval, 2000));
    pump();
    return async () => {
        stopped = true;
        clearInterval(timer);
        matchEvents.off("ball", pump);
        await Promise.all(tasks);
    };
}
