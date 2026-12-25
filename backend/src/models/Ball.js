import mongoose from "mongoose";
import { scoreboardSchema } from "./Match.js";

const ballSchema = new mongoose.Schema({
    matchId: { type: String, required: true },
    seq: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    matchCycle: Number, innings: Number, over: Number, ballNumber: Number,
    batsman: String, bowler: String, batterRuns: Number, extras: Number,
    extraType: String, totalRuns: Number, isLegal: Boolean, isWicket: Boolean,
    dismissal: String, scoreboard: { type: scoreboardSchema, required: true },
    overComplete: Boolean, inningsComplete: Boolean, matchComplete: Boolean,
    commentary: String, timestamp: { type: Date, default: Date.now }
}, { versionKey: false });

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

export default mongoose.model("Ball", ballSchema);
