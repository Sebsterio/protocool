import mongoose from "mongoose";

// When an account last published or updated protocols in the library, for the daily limit (limits.ts). The published
// protocols themselves don't tell: one that is unpublished is gone, and it still counts.
const schema = new mongoose.Schema(
	{
		userId: { type: mongoose.Schema.Types.ObjectId, required: true },
		changes: { type: [Date], required: true },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ userId: 1 }, { unique: true });

export default mongoose.model("PublishCounter", schema, "publishCounters");
