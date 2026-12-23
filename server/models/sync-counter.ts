import mongoose from "mongoose";

// The user's counters. `rev`: every push takes its revisions from it (ADR 0020). `bytes`: the size of the user's
// records together, for the storage limit (limits.ts, #134). lockOwner (owner.ts)
// serializes concurrent pushes.
const schema = new mongoose.Schema(
	{
		userId: { type: mongoose.Schema.Types.ObjectId, required: true },
		rev: { type: Number, required: true },
		bytes: { type: Number },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ userId: 1 }, { unique: true });

export default mongoose.model("SyncCounter", schema, "syncCounters");
