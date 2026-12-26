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
    commentary: String, timestamp: { type: Date, default: Date.now },
    commentaryStatus: { type: String, enum: ["pending", "generated", "fallback"], default: "pending" },
    commentaryProvider: { type: String, enum: ["groq", "gemini"] },
    commentaryModel: String,
    retryCommentaryAt: { type: Date, select: false }
}, { versionKey: false });

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ commentaryStatus: 1, _id: 1 });
ballSchema.index({ retryCommentaryAt: 1 }, { sparse: true });
ballSchema.index({ matchId: 1, matchCycle: 1, innings: 1, over: 1 });

export default mongoose.model("Ball", ballSchema);
