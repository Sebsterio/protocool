// The limit on sign-in attempts per email address (ADR 0024 has the ones per IP address). After some wrong passwords in a
// row, each further attempt has to wait, longer each time, up to a minute. It is a delay and not a lock, so that nobody can
// shut a user out for long. Devices that are signed in don't notice.
import mongoose from "mongoose";
import { createHmac } from "node:crypto";

import { FREE_SIGN_IN_ATTEMPTS, SIGN_IN_DELAY_MAX_MS, SIGN_IN_DELAY_MS } from "./limits.ts";
import SignInFailure from "./models/sign-in-failure.ts";

const DUPLICATE_KEY = 11000;

/** Better Auth compares addresses in lower case too. */
const keyOf = (email: string, secret: string) =>
	createHmac("sha256", secret).update(email.toLowerCase()).digest("hex");

/**
 * Counts an attempt before its password is checked, so that attempts at the same moment can't get past the limit. Returns
 * false when it comes too early; that one isn't counted.
 */
export async function countSignIn(email: string, secret: string): Promise<boolean> {
	const key = keyOf(email, secret);
	const now = new Date();
	const count = { $add: [{ $ifNull: ["$count", 0] }, 1] };
	const beyond = { $subtract: ["$count", FREE_SIGN_IN_ATTEMPTS] };
	const delay = {
		$min: [SIGN_IN_DELAY_MAX_MS, { $multiply: [SIGN_IN_DELAY_MS, { $pow: [2, beyond] }] }],
	};
	const attempt = () =>
		// The driver's own method: Mongoose doesn't cast pipelines. It is one step, also for several server instances
		SignInFailure.collection.updateOne(
			{ key, nextAt: { $lte: now } },
			[
				{ $set: { key, lastAt: now, count } },
				{
					$set: { nextAt: { $cond: [{ $gte: [beyond, 0] }, { $add: [now, delay] }, new Date(0)] } },
				},
			],
			{ upsert: true }
		);
	// The address has a record that doesn't match, because it is too early, or because another first attempt has just made it
	const isTaken = (error: unknown) =>
		error instanceof mongoose.mongo.MongoServerError && error.code === DUPLICATE_KEY;
	for (let isRetry = false; ; isRetry = true)
		try {
			await attempt();
			return true;
		} catch (error) {
			if (!isTaken(error)) throw error;
			if (isRetry) return false;
		}
}

/** The password was right: the next wrong one is the first again. */
export const forgetFailures = (email: string, secret: string) =>
	SignInFailure.deleteOne({ key: keyOf(email, secret) });
