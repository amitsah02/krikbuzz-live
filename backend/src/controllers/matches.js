import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import { deliver } from "../simulator/demo.js";

export async function listMatches(req, res) {
    const matches = await Match.find({}, "-_id -__v").lean();
    res.json({ matches });
}

export async function replay(req, res) {
    const { since = "0" } = req.query;
    if (typeof since !== "string" || !/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
        return res.status(400).json({ error: "since must be a non-negative safe integer" });
    }
    const matchId = req.params.id;
    if (!await Match.exists({ matchId })) return res.status(404).json({ error: "Match not found" });
    const balls = await Ball.find({ matchId, seq: { $gt: Number(since) } }, "-_id").sort({ seq: 1 }).lean();
    res.json({ balls });
}

export async function simulate(req, res) {
    const ball = await deliver(req.params.id);
    if (!ball) return res.status(404).json({ error: "Match not found" });
    res.status(201).json({ ball });
}
