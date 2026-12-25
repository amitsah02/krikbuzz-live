import mongoose from "mongoose";

export const scoreboardSchema = new mongoose.Schema({
    matchCycle: Number, innings: Number, status: String,
    battingTeam: String, bowlingTeam: String,
    totalRuns: Number, wickets: Number, legalBalls: Number,
    overs: String, runRate: Number, target: Number,
    striker: String, nonStriker: String, bowler: String
}, { _id: false });

const matchSchema = new mongoose.Schema({
    matchId: { type: String, required: true, unique: true },
    lastSeq: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    teams: { type: [{ name: String, players: [String], _id: false }], required: true },
    scoreboard: { type: scoreboardSchema, required: true },
    stats: { type: mongoose.Schema.Types.Mixed, required: true }
}, { timestamps: true });

export default mongoose.model("Match", matchSchema);
