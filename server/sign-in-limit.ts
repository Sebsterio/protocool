// The limit on attempts with a password: per email address at sign-in, and per account for its known browsers and for what
// a session can do with the password (ADR 0024 has the limits per IP address). After some wrong passwords in a row, each further attempt has to
// wait, longer each time, up to a minute.
//
// The delay alone would let a stranger keep the owner waiting. So a browser that has signed in to the account gets a cookie,
// and the attempts of such browsers are counted apart from everyone else's. Only on a new device can the owner have to wait
// for a stranger. A browser remembers the last account only. Devices that are signed in don't notice any of it.
//
// Every other browser is also counted per network and address, and after 10 wrong passwords that network is blocked for a
// day, for that address only. So is a network, or a browser, that creates many accounts (#481).
import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import { z } from "zod";

import type { Waits } from "./limits.ts";
import NetworkAttempt from "./models/network-attempt.ts";
import SignInFailure from "./models/sign-in-failure.ts";

const DUPLICATE_KEY = 11000;

export const MAX_EMAIL_LENGTH = 254; // the longest that mail can be sent to (RFC 5321)
const MAX_PASSWORD_LENGTH = 128; // Better Auth's
const MIN_NEW_PASSWORD_LENGTH = 8; // Better Auth's

/** The cookie of a browser that has signed in (`knownBrowser`), signed. Signing out leaves it. */
export const KNOWN_BROWSER_COOKIE = "protocool.known-browser";
/** The cookie of a browser that has created an account: a random id, signed. It lasts as long as its count. */
export const SIGN_UP_BROWSER_COOKIE = "protocool.sign-ups";
export const SIGN_UP_BROWSER_SECONDS = 24 * 60 * 60;
export const KNOWN_BROWSER_SECONDS = 400 * 24 * 60 * 60; // the longest that browsers keep one

/** A password that Better Auth compares; it refuses others without a look. */
export const isCheckable = (password: unknown): password is string =>
	typeof password === "string" && password.length > 0 && password.length <= MAX_PASSWORD_LENGTH;

/** A new password that Better Auth accepts; with another one it doesn't look at the old one. */
export const isAcceptable = (password: unknown): password is string =>
	isCheckable(password) && password.length >= MIN_NEW_PASSWORD_LENGTH;

/** An email address that Better Auth accepts, and mail can be sent to. */
export const isAddress = (email: unknown): email is string =>
	typeof email === "string" &&
	email.length <= MAX_EMAIL_LENGTH &&
	z.email().safeParse(email).success; // Better Auth's own check

/** An attempt that Better Auth will check. What it refuses unchecked isn't counted, so it leaves no record. */
export const isAttempt = (email: unknown, password: unknown): email is string =>
	isAddress(email) && isCheckable(password);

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
	/** The attempts for one address from one network. */
	network: (email: string, network: string) =>
		hash(secret, "network", network, email.toLowerCase()),
	/** The accounts created from one network, and by one browser. */
	signUps: (network: string) => hash(secret, "sign-ups", network),
	signUpsOf: (browser: string) => hash(secret, "sign-ups-browser", browser),
	/** The emails for one address, by kind, and the requests for a new password from one network. */
	emails: (kind: string, email: string) => hash(secret, "emails", kind, email.toLowerCase()),
	resets: (network: string) => hash(secret, "resets", network),
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** Which collection counts it. */
type Counter = typeof SignInFailure | typeof NetworkAttempt;

/**
 * Counts an attempt before its password is checked, so that attempts at the same moment can't get past the limit. Returns
 * false when it comes too early; that one isn't counted.
 */
export async function countAttempt(counter: Counter, _id: string, waits: Waits): Promise<boolean> {
	const now = new Date();
	// The database forgets a record a day after its last attempt, but it can take a minute longer
	const isOver = { $lte: ["$lastAt", new Date(now.getTime() - DAY_MS)] };
	const count = { $cond: [isOver, 1, { $add: [{ $ifNull: ["$count", 0] }, 1] }] };
	const wait = { $arrayElemAt: [waits, { $subtract: [{ $min: ["$count", waits.length] }, 1] }] };
	// In the past when there is no wait: attempts at the same moment can arrive in another order, from another clock too
	const nextAt = { $cond: [{ $gt: [wait, 0] }, { $add: [now, wait] }, new Date(0)] };
	const attempt = () =>
		// The driver's own method: Mongoose doesn't cast pipelines. It is one step, also for several server instances
		mongoose.connection
			.collection<{ _id: string }>(counter.collection.name)
			.updateOne(
				{ _id, nextAt: { $lte: now } },
				[{ $set: { lastAt: now, count } }, { $set: { nextAt } }],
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

/** How long the next attempt has to wait, in ms; 0 when it needn't. */
export async function waitFor(counter: Counter, _id: string): Promise<number> {
	const found = await mongoose.connection
		.collection<{ _id: string; nextAt: Date }>(counter.collection.name)
		.findOne({ _id });
	return found ? Math.max(0, found.nextAt.getTime() - Date.now()) : 0;
}

/** A wait as people say it, rounded up: "1 minute", "3 hours". */
export function inWords(ms: number): string {
	const minutes = Math.max(1, Math.ceil(ms / 60_000));
	const [count, unit] = minutes < 60 ? [minutes, "minute"] : [Math.ceil(minutes / 60), "hour"];
	return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** The password was right, or the account is gone. */
export const forgetAttempts = (...keys: string[]) =>
	SignInFailure.deleteMany({ _id: { $in: keys } });

/** The password was right: this network may try again as before. */
export const forgetNetworkAttempts = (key: string) => NetworkAttempt.deleteOne({ _id: key });

/** Takes back what a key was last counted for, because it didn't happen. The next one waits this long. */
export const uncountAttempt = (_id: string, ms: number) =>
	NetworkAttempt.updateOne(
		{ _id, count: { $gt: 0 } },
		{ $inc: { count: -1 }, $set: { nextAt: new Date(Date.now() + ms) } }
	);
