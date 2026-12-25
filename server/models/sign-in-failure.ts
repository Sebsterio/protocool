import mongoose from "mongoose";

const DAY_SECONDS = 24 * 60 * 60;

// The wrong passwords in a row for one email address (sign-in-limit.ts), whether it has an account or not. `key` is a hash
// of the address. A day after the last one they are forgotten.
const schema = new mongoose.Schema(
	{
		key: { type: String, required: true },
		count: { type: Number, required: true },
		lastAt: { type: Date, required: true },
		/** The next attempt counts from here. */
		nextAt: { type: Date, required: true },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ key: 1 }, { unique: true });
schema.index({ lastAt: 1 }, { expireAfterSeconds: DAY_SECONDS });

export default mongoose.model("SignInFailure", schema, "signInFailures");
