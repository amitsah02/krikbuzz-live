import mongoose from "mongoose";

const schema = new mongoose.Schema({
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    text: { type: String, trim: true, required: true, validate: value => [...value].length <= 300 }
}, { timestamps: { updatedAt: false }, versionKey: false });

schema.index({ matchId: 1, createdAt: -1, _id: -1 });

export default mongoose.model("Chat", schema);
