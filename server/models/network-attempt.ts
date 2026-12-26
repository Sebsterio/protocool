import mongoose from "mongoose";

const DAY_SECONDS = 24 * 60 * 60;

// The log-ins with a wrong password from one network to one address, the accounts created from one network or browser, the
// emails to one address, and the requests for a new password from one network (sign-in-limit.ts). `_id` is a hash of which, so neither an IP address nor an email address is stored here. A day after the
// last one they are forgotten.
const schema = new mongoose.Schema(
	{
		_id: { type: String, required: true },
		count: { type: Number, required: true },
		lastAt: { type: Date, required: true },
		/** The next attempt counts from here. */
		nextAt: { type: Date, required: true },
	},
	{ strict: "throw", versionKey: false }
);
schema.index({ lastAt: 1 }, { expireAfterSeconds: DAY_SECONDS });

export default mongoose.model("NetworkAttempt", schema, "networkAttempts");
