import mongoose from "mongoose";

const TWO_DAYS_SECONDS = 2 * 24 * 60 * 60;

// How many emails of a kind were sent on a day (email.ts). `_id` is the day in UTC and the kind: "2026-12-26:reset". It
// holds nothing about whom they went to.
const schema = new mongoose.Schema(
	{
		_id: { type: String, required: true },
		count: { type: Number, required: true },
		at: { type: Date, required: true },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ at: 1 }, { expireAfterSeconds: TWO_DAYS_SECONDS });

export default mongoose.model("EmailCount", schema, "emailCounts");
