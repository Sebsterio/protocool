// Waits for the collections and indexes of a new database (#356). Mongoose and Better Auth create theirs in the
// background, and the first sign-up runs a transaction on the same collections. Once, in CI, it never got an answer.
// The cause isn't known, but no request has to come that early: /api/health answers 503 until this is done, and Cloud Run
// sends no traffic before that.
import mongoose from "mongoose";
import type { Logger } from "pino";

import type { Auth } from "./auth.ts";

/** Better Auth's indexes that its requests use, by collection. */
const AUTH_INDEXES: Record<string, string[]> = {
	user: ["user_email_uidx"],
	session: ["session_token_uidx", "session_userId_idx"],
	account: ["account_userId_idx"],
	rateLimit: ["rateLimit_key_uidx"],
	verification: ["verification_identifier_idx"],
};
/** Longer than any of Better Auth's own limits. */
const COUNTS_KEPT_MS = 5 * 60_000;
const LOOK_AGAIN_MS = 50;
/** The app works without an index, so the server starts after this time all the same. */
const GIVE_UP_MS = 5000;

const missingIn = async (collection: string): Promise<string[]> => {
	const expected = AUTH_INDEXES[collection]!;
	try {
		const found = await mongoose.connection.collection(collection).indexes();
		return expected.filter((name) => !found.some((index) => index.name === name));
	} catch {
		return expected; // the collection doesn't exist yet
	}
};

/** Better Auth logs an index that it can't create, but doesn't say when it is done. So this looks for them. An index that
 * is still being built counts as there: that takes long only in a collection full of data, not in a new database. */
async function authIndexes(
	getAuth: () => Auth,
	signal: AbortSignal,
	setMissing: (names: string[]) => void
): Promise<void> {
	await getAuth().$context; // building it starts them
	while (!signal.aborted) {
		const missing = (await Promise.all(Object.keys(AUTH_INDEXES).map(missingIn))).flat();
		setMissing(missing);
		if (missing.length === 0) return;
		await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
	}
}

/**
 * Returns a function that resolves once the indexes are there. Call it with a connection. It never rejects: a failure, or
 * indexes that aren't there in time, are logged, and don't keep the server from starting.
 */
export function createIndexCheck(
	getAuth: () => Auth,
	logger: Logger,
	giveUpMs = GIVE_UP_MS
): () => Promise<void> {
	let done: Promise<void> | undefined;
	const wait = async () => {
		const giveUp = new AbortController();
		let missing: string[] | undefined; // Better Auth's own message about one doesn't go through our log
		let timer: NodeJS.Timeout | undefined;
		const tooLate = new Promise<void>((resolve) => {
			timer = setTimeout(() => {
				logger.error({ missing }, "The database's indexes aren't there yet; starting without them");
				giveUp.abort();
				resolve();
			}, giveUpMs);
		});
		const failed = (err: unknown) =>
			logger.error({ err }, "Creating the database's indexes failed");
		const all = Promise.all([
			// The same promise that Mongoose started when it connected
			...Object.values(mongoose.models).map((model) => model.init().catch(failed)),
			// Better Auth removes a link that is too old only when somebody opens one, and it holds the user's id
			mongoose.connection
				.collection("verification")
				.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
				.catch(failed),
			// The same for a login that nobody uses any more
			mongoose.connection
				.collection("session")
				.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
				.catch(failed),
			// Better Auth removes a count that is over when anyone comes back, and this what was left before: it holds the IP
			// address (A-39)
			mongoose.connection
				.collection("rateLimit")
				.deleteMany({ lastRequest: { $lt: Date.now() - COUNTS_KEPT_MS } })
				.catch((err: unknown) => logger.error({ err }, "Deleting old request counts failed")),
			authIndexes(getAuth, giveUp.signal, (names) => (missing = names)).catch(failed),
		]);
		await Promise.race([all, tooLate]);
		clearTimeout(timer);
	};
	return () => (done ??= wait());
}
