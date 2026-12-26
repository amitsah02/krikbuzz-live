import { buckets } from "../engine/predictions.js";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import { withMatch } from "../simulator/demo.js";
import { leaderboard } from "../services/settlement.js";

async function windowFor(match) {
    const { matchId, scoreboard } = match;
    const { innings, matchCycle, legalBalls } = scoreboard;
    const currentOver = Math.floor(legalBalls / 6) + 1;
    const started = Boolean(await Ball.exists({ matchId, matchCycle, innings, over: currentOver }));
    const target = { matchCycle, innings, over: currentOver + Number(started) };
    // Once over 20 starts, the next over is the following innings opener.
    if (target.over > 20) {
        target.over = 1;
        target.innings = innings === 1 ? 2 : 1;
        if (innings === 2) target.matchCycle++;
    }
    return { matchCycle, innings, currentOver, currentOverLocked: started, target };
}

export async function eligibility(req, res) {
    const matchId = req.params.id;
    const state = await withMatch(matchId, async match => {
        if (!match) return null;
        const window = await windowFor(match);
        const prediction = await Prediction.findOne({ matchId, userId: req.user._id, ...window.target }).lean();
        return { ...window, open: !prediction, prediction };
    });
    if (!state) return res.status(404).json({ error: "Match not found" });
    res.json(state);
}

export async function predictionHistory(req, res) {
    const { limit = "20" } = req.query;
    if (typeof limit !== "string" || !/^[1-9]\d*$/.test(limit) || Number(limit) > 100) {
        return res.status(400).json({ error: "limit must be an integer from 1 to 100" });
    }
    const matchId = req.params.id;
    if (!await Match.exists({ matchId })) return res.status(404).json({ error: "Match not found" });
    const predictions = await Prediction.find({ matchId, userId: req.user._id })
        .sort({ createdAt: -1, _id: -1 }).limit(Number(limit)).lean();
    res.json({ predictions });
}

export async function submit(req, res) {
    const { innings, over, bucket } = req.body ?? {};
    if (![1, 2].includes(innings) || !Number.isInteger(over) || over < 1 || over > 20 || !buckets.includes(bucket)) {
        return res.status(400).json({ error: "Invalid innings, over or bucket" });
    }
    const matchId = req.params.id;
    try {
        const prediction = await withMatch(matchId, async match => {
            if (!match) return null;
            const { target } = await windowFor(match);
            if (target.innings !== innings || target.over !== over) return false;
            return Prediction.create({ userId: req.user._id, matchId, ...target, bucket });
        });
        if (prediction === null) return res.status(404).json({ error: "Match not found" });
        if (!prediction) return res.status(409).json({ error: "Over locked or not next" });
        res.status(201).json({ prediction });
    } catch (error) {
        if (error.code !== 11000) throw error;
        res.status(409).json({ error: "Prediction already submitted" });
    }
}

export async function rankings(req, res) {
    const matchId = req.params.id;
    if (!await Match.exists({ matchId })) return res.status(404).json({ error: "Match not found" });
    res.json({ leaderboard: await leaderboard(matchId) });
}
