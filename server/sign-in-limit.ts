// The limit on attempts with a password per email address (ADR 0024 has the ones per IP address). After some wrong passwords
// in a row, each further attempt has to wait, longer each time, up to a minute.
//
// The delay alone would let a stranger keep the owner waiting. So a browser that has signed in to the account gets a cookie,
// and its attempts are counted apart from everyone else's. Only on a new device can the owner have to wait for a stranger.
// Devices that are signed in don't notice any of it.
import mongoose from "mongoose";
import { createHmac, randomUUID } from "node:crypto";

import { FREE_SIGN_IN_ATTEMPTS, SIGN_IN_DELAY_MAX_MS, SIGN_IN_DELAY_MS } from "./limits.ts";
import SignInFailure from "./models/sign-in-failure.ts";

const DUPLICATE_KEY = 11000;

export const MAX_EMAIL_LENGTH = 254; // the longest that mail can be sent to (RFC 5321)

/** The cookie of a browser that has signed in: signed, and good for one address. Signing out leaves it. */
export const KNOWN_BROWSER_COOKIE = "protocool.known-browser";
export const KNOWN_BROWSER_SECONDS = 400 * 24 * 60 * 60; // the longest that browsers keep one

/** An attempt that Better Auth will check. What it refuses unchecked isn't counted, so it leaves no record. */
export const isAttempt = (email: unknown, password: unknown): email is string =>
	typeof email === "string" &&
	email.length <= MAX_EMAIL_LENGTH &&
	/^[^\s@]+@[^\s@]+$/.test(email) &&
	typeof password === "string" &&
	password.length > 0;

/** The prefix keeps these apart from the signatures of cookies, which use the same secret. */
const hash = (secret: string, ...parts: string[]) =>
	createHmac("sha256", secret)
		.update(["sign-in", ...parts].join(":"))
		.digest("hex");

/** Better Auth compares addresses in lower case too. */
const addressOf = (email: string, secret: string) => hash(secret, email.toLowerCase());

/** The value of a new cookie for a browser that has just signed in with this address. */
export const newKnownBrowser = (email: string, secret: string) =>
	`${addressOf(email, secret)}.${randomUUID()}`;

/** Under what an attempt counts: the address, or this browser if it has signed in with it. `cookie`: its verified value. */
function keyOf(email: string, secret: string, cookie: string | null | undefined) {
	const address = addressOf(email, secret);
	return cookie?.startsWith(`${address}.`) ? hash(secret, "browser", cookie) : address;
}

/**
 * Counts an attempt before its password is checked, so that attempts at the same moment can't get past the limit. Returns
 * false when it comes too early; that one isn't counted.
 */
export async function countAttempt(
	email: string,
	secret: string,
	cookie?: string | null
): Promise<boolean> {
	const _id = keyOf(email, secret, cookie);
	const now = new Date();
	const count = { $add: [{ $ifNull: ["$count", 0] }, 1] };
	const beyond = { $subtract: ["$count", FREE_SIGN_IN_ATTEMPTS] };
	const delay = {
		$min: [SIGN_IN_DELAY_MAX_MS, { $multiply: [SIGN_IN_DELAY_MS, { $pow: [2, beyond] }] }],
	};
	const attempt = () =>
		// The driver's own method: Mongoose doesn't cast pipelines. It is one step, also for several server instances
		mongoose.connection.collection<{ _id: string }>(SignInFailure.collection.name).updateOne(
			{ _id, nextAt: { $lte: now } },
			[
				{ $set: { lastAt: now, count } },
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
export const forgetFailures = (email: string, secret: string, cookie?: string | null) =>
	SignInFailure.deleteOne({ _id: keyOf(email, secret, cookie) });
