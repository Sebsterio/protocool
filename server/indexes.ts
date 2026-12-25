// Waits for the database's collections and indexes (#356). On a new database, Mongoose and Better Auth create theirs in
// the background, and the first sign-up runs a transaction on the same collections. Once, in CI, it never got an answer.
// The cause isn't known, but no request has to come that early: /api/health answers 503 until this is done, and Cloud Run
// sends no traffic before that.
import mongoose from "mongoose";
import type { Logger } from "pino";

import type { Auth } from "./auth.ts";

/** Better Auth's collections with indexes that its requests use. */
const AUTH_COLLECTIONS = ["user", "session", "account", "rateLimit"];
/** Better Auth starts its indexes and reports nothing, so this looks for them. Without the rights to create them it works
 * all the same, so this gives up after a while. */
const LOOK_AGAIN_MS = 50;
const GIVE_UP_MS = 10_000;

const hasIndexes = async (name: string): Promise<boolean> => {
	const indexes = await mongoose.connection.collection(name).indexes();
	return indexes.length > 1; // more than the one on _id
};

async function authIndexes(getAuth: () => Auth): Promise<void> {
	await getAuth().$context; // building it starts them
	const end = performance.now() + GIVE_UP_MS;
	for (;;) {
		// A collection that doesn't exist yet is an error
		const found = await Promise.all(
			AUTH_COLLECTIONS.map((name) => hasIndexes(name).catch(() => false))
		);
		if (found.every(Boolean)) return;
		if (performance.now() > end) throw new Error("Better Auth's indexes are missing");
		await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
	}
}

/**
 * Returns a function that resolves once every index is there. Call it with a connection. It never rejects: the app works
 * without an index, so a failure is logged and doesn't keep the server from starting.
 */
export function createIndexCheck(getAuth: () => Auth, logger: Logger): () => Promise<void> {
	let done: Promise<void> | undefined;
	const wait = async () => {
		const results = await Promise.allSettled([
			// The same promise that Mongoose started when it connected
			...Object.values(mongoose.models).map((model) => model.init()),
			authIndexes(getAuth),
		]);
		for (const result of results)
			if (result.status === "rejected")
				logger.error({ err: result.reason }, "Creating the database's indexes failed");
	};
	return () => (done ??= wait());
}
