import mongoose from "mongoose";

// Legacy day keys hold the shared commentary cap. Namespaced keys also
// account for interactive calls, token usage and provider cooldowns.
const schema = new mongoose.Schema({
    _id: String,
    requests: Number,
    tokens: Number,
    usedAt: Number,
    blockedUntil: Date,
    daily: Boolean,
    createdAt: { type: Date, default: Date.now, expires: "3d" }
});

export default mongoose.model("CommentaryBudget", schema);
