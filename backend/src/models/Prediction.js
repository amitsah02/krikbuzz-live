import mongoose from "mongoose";
import { buckets } from "../engine/predictions.js";

const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    matchId: { type: String, required: true },
    matchCycle: { type: Number, min: 1, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, min: 1, max: 20, required: true, validate: Number.isInteger },
    bucket: { type: String, enum: buckets, required: true },
    status: { type: String, enum: ["pending", "scored", "void"], default: "pending" },
    actualRuns: { type: Number, default: null },
    points: { type: Number, default: 0 },
    scoredAt: { type: Date, default: null }
}, { timestamps: true, versionKey: false });

schema.index({ userId: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 }, { unique: true });
schema.index({ status: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 });
schema.index({ matchId: 1, status: 1, userId: 1 });
schema.index({ userId: 1, matchId: 1, createdAt: -1, _id: -1 });

export default mongoose.model("Prediction", schema);
