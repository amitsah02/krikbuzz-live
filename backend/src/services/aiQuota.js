import Budget from "../models/CommentaryBudget.js";
import { nextPacificDay, pacificDay, Unavailable } from "./providerHttp.js";

const DAY = 86400000;
// Daily requests that less important features must leave for these.
const reserves = { moderation: ["AI_MODERATION_RESERVE", 5], ask: ["AI_ASK_RESERVE", 10] };

function limit(name, fallback) {
    const value = Number(process.env[name] || fallback);
    return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

// Single simulator per database. The short rolling window is process-local.
// Daily counters and upstream pauses are shared across worker restarts.
const windows = new Map();

function minuteSlot(id, config, now, tokens) {
    const groq = config.provider === "groq";
    const rpm = limit(config.prefix + "_RPM", groq ? 10 : 60);
    const tpm = limit(config.prefix + "_TPM", groq ? 8000 : 100000);
    const slots = (windows.get(id) ?? []).filter(slot => slot.start > now - 60000);
    // Leave one request and a tenth of the tokens for each more important feature on this model.
    const leave = config.sharedWith.length;
    const full = slots.length >= rpm - leave ||
        slots.reduce((sum, entry) => sum + entry.tokens, tokens) > tpm * (1 - leave / 10);
    if (full && config.task !== "moderation") {
        throw new Unavailable(429, (slots[0]?.start ?? now) + 60000, false, true);
    }
    const slot = { start: now, tokens };
    slots.push(slot);
    windows.set(id, slots);
    return slot;
}

// What is still used after the provider has given some of it back since the last request.
function afterRefill(field, perDay, now) {
    const elapsed = { $max: [0, { $subtract: [now, { $ifNull: ["$usedAt", now] }] }] };
    return { $max: [0, { $subtract: [{ $ifNull: ["$" + field, 0] }, { $multiply: [elapsed, perDay / DAY] }] }] };
}

// Counts a request before it is sent, or refuses it to leave room for more important features.
// Nothing is more important than chat moderation, so that is counted but only the provider can refuse it.
export async function reserve(config) {
    const { provider, model, prefix, task, sharedWith } = config;
    const id = provider + ":" + model;
    const now = Date.now();
    const pause = await Budget.findById("pause:" + id).lean();
    if (pause?.blockedUntil > now) throw new Unavailable(429, +pause.blockedUntil, pause.daily);

    // Groq returns its daily allowance bit by bit: at 100 a day, one request every 14.4 minutes.
    // Gemini resets everything at midnight Pacific, so its counter is stored per date instead.
    const groq = provider === "groq";
    const rpd = limit(prefix + "_DAILY_REQUESTS", groq ? 100 : 20);
    const tpd = limit(prefix + "_DAILY_TOKENS", groq ? 200000 : 1000000);
    const key = "usage:" + id + (groq ? "" : ":" + pacificDay.format(now));
    const used = await Budget.findOneAndUpdate({ _id: key }, [{ $set: {
        requests: afterRefill("requests", groq ? rpd : 0, now),
        tokens: afterRefill("tokens", groq ? tpd : 0, now),
        // Never move back in time, or the same minutes would be refunded twice.
        usedAt: { $max: ["$usedAt", now] }, createdAt: new Date(now)
    } }], { upsert: true, returnDocument: "after", updatePipeline: true }).lean();

    const reserved = sharedWith.reduce((sum, feature) => sum + limit(...reserves[feature]), 0);
    const requestCeiling = rpd - reserved;
    const tokenCeiling = Math.floor(tpd * Math.max(0, 1 - reserved / Math.max(1, rpd)));
    // Charge estimates before dispatch, then reconcile with measured usage.
    const estimate = task === "commentary" ? 2500 : 1000;
    const slot = minuteSlot(id, config, now, estimate);
    const releaseSlot = () => windows.set(id, windows.get(id).filter(s => s !== slot));
    try {
        const room = task === "moderation" ? {}
            : { requests: { $lte: requestCeiling - 1 }, tokens: { $lte: tokenCeiling - estimate } };
        const claimed = await Budget.updateOne({ _id: key, ...room }, { $inc: { requests: 1, tokens: estimate } });
        if (!claimed.modifiedCount) {
            const missing = Math.max((used.requests + 1 - requestCeiling) / rpd, (used.tokens + estimate - tokenCeiling) / tpd);
            const refilled = now + Math.min(DAY, Math.max(1000, Math.ceil(missing * DAY)));
            throw new Unavailable(429, groq ? refilled : nextPacificDay(now), true, true);
        }
    } catch (error) {
        releaseSlot();
        throw error;
    }

    return {
        async cancel() {
            releaseSlot();
            await Budget.updateOne({ _id: key }, { $inc: { requests: -1, tokens: -estimate } });
        },
        async finish({ tokens, headers }) {
            const update = {};
            if (Number.isSafeInteger(tokens) && tokens > 0) {
                slot.tokens = tokens;
                update.$inc = { tokens: tokens - estimate };
            }
            // Groq exposes remaining requests for the organization, including other clients.
            const remaining = headers?.get("x-ratelimit-remaining-requests");
            if (remaining && /^\d+$/.test(remaining)) update.$max = { requests: rpd - Number(remaining) };
            if (Object.keys(update).length) await Budget.updateOne({ _id: key }, update);
        },
        async pause(error) {
            if (!(error.retryAt > Date.now())) return;
            await Budget.updateOne({ _id: "pause:" + id }, {
                $max: { blockedUntil: new Date(error.retryAt) },
                $set: { daily: error.daily, createdAt: new Date(error.retryAt) }
            }, { upsert: true });
        }
    };
}
