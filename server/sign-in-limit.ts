// The limit on attempts with a password: per email address at sign-in, and per account for its known browsers and for what
// a session can do with the password (ADR 0024 has the limits per IP address). After some wrong passwords in a row, each further attempt has to
// wait, longer each time, up to a minute.
//
// The delay alone would let a stranger keep the owner waiting. So a browser that has signed in to the account gets a cookie,
// and the attempts of such browsers are counted apart from everyone else's. Only on a new device can the owner have to wait
// for a stranger. A browser remembers the last account only. Devices that are signed in don't notice any of it.
import mongoose from "mongoose";
import { createHmac } from "node:crypto";

import { FREE_SIGN_IN_ATTEMPTS, SIGN_IN_DELAY_MAX_MS, SIGN_IN_DELAY_MS } from "./limits.ts";
import SignInFailure from "./models/sign-in-failure.ts";

const DUPLICATE_KEY = 11000;

export const MAX_EMAIL_LENGTH = 254; // the longest that mail can be sent to (RFC 5321)
const MAX_PASSWORD_LENGTH = 128; // Better Auth's
const MIN_NEW_PASSWORD_LENGTH = 8; // Better Auth's

/** The cookie of a browser that has signed in (`knownBrowser`), signed. Signing out leaves it. */
export const KNOWN_BROWSER_COOKIE = "protocool.known-browser";
export const KNOWN_BROWSER_SECONDS = 400 * 24 * 60 * 60; // the longest that browsers keep one

/** A password that Better Auth compares; it refuses others without a look. */
export const isCheckable = (password: unknown): password is string =>
	typeof password === "string" && password.length > 0 && password.length <= MAX_PASSWORD_LENGTH;

/** A new password that Better Auth accepts; with another one it doesn't look at the old one. */
export const isAcceptable = (password: unknown): password is string =>
	isCheckable(password) && password.length >= MIN_NEW_PASSWORD_LENGTH;

/** An attempt that Better Auth will check. What it refuses unchecked isn't counted, so it leaves no record. */
export const isAttempt = (email: unknown, password: unknown): email is string =>
	typeof email === "string" &&
	email.length <= MAX_EMAIL_LENGTH &&
	/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
	isCheckable(password);

/** The prefix keeps these apart from the signatures of cookies, which use the same secret. */
const hash = (secret: string, ...parts: string[]) =>
	createHmac("sha256", secret)
		.update(["sign-in", ...parts].join(":"))
		.digest("hex");

/**
 * The value of a known browser's cookie. It ends with the password it signed in with: a new password makes strangers of
 * the others, such as the browser of someone who knew the old one.
 */
export const knownBrowser = (secret: string, userId: string, passwordHash: string) =>
	`${userId}.${hash(secret, "browser", passwordHash)}`;

/** Under what an attempt counts. */
export const attemptKeys = (secret: string) => ({
	/** Better Auth compares addresses in lower case too. */
	address: (email: string) => hash(secret, "address", email.toLowerCase()),
	/** All the browsers that have signed in to this account: one count, so more cookies give no more attempts. */
	knownBrowser: (userId: string) => hash(secret, "known", userId),
	/** What needs a session and the password too: a new password, and the deletion of the account. */
	withSession: (userId: string) => hash(secret, "deletion", userId),
});

/**
 * Counts an attempt before its password is checked, so that attempts at the same moment can't get past the limit. Returns
 * false when it comes too early; that one isn't counted.
 */
export async function countAttempt(_id: string): Promise<boolean> {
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

/** The password was right, or the account is gone. */
export const forgetAttempts = (...keys: string[]) =>
	SignInFailure.deleteMany({ _id: { $in: keys } });
