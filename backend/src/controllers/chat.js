import Chat from "../models/Chat.js";
import Match from "../models/Match.js";
import { reserveAttempt } from "../services/chatLimit.js";
import { moderate } from "../services/moderation.js";
import { failureReason } from "../services/aiProvider.js";

export async function postChat(req, res) {
    const matchId = req.params.id;
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text || [...text].length > 300) {
        return res.status(400).json({ error: "Enter a message of 1 to 300 characters" });
    }
    if (!await Match.exists({ matchId })) return res.status(404).json({ error: "Match not found" });
    const retry = reserveAttempt(req.user.id);
    if (retry) {
        res.set("Retry-After", String(retry));
        return res.status(429).json({ error: "Too many messages. Please wait before posting again." });
    }

    let allowed;
    try {
        allowed = await moderate(text);
    } catch (error) {
        console.warn("Chat moderation unavailable", failureReason(error));
        return res.status(503).json({ error: "Moderation temporarily unavailable. Please try again later." });
    }
    if (!allowed) return res.status(422).json({ error: "Message rejected. Please keep chat respectful." });

    const message = await Chat.create({ matchId, userId: req.user._id, name: req.user.name, text });
    req.app.locals.broadcast?.(matchId, { type: "chat", message });
    res.status(201).json({ message });
}

export async function history(req, res) {
    const matchId = req.params.id;
    const { limit = "50", before } = req.query;
    if (typeof limit !== "string" || !/^([1-9]\d?|100)$/.test(limit)) {
        return res.status(400).json({ error: "Limit must be an integer from 1 to 100" });
    }
    if (!await Match.exists({ matchId })) return res.status(404).json({ error: "Match not found" });
    const filter = { matchId };
    if (before !== undefined) {
        const cursor = typeof before === "string" && /^[a-f\d]{24}$/i.test(before)
            ? await Chat.findOne({ matchId, _id: before }, "createdAt").lean() : null;
        if (!cursor) return res.status(400).json({ error: "Invalid chat cursor" });
        filter.$or = [
            { createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }
        ];
    }
    const messages = await Chat.find(filter).sort({ createdAt: -1, _id: -1 }).limit(Number(limit)).lean();
    res.json({ messages: messages.reverse() });
}
