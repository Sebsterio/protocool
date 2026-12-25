import { endpoints } from "@app/shared";
import mongoose from "mongoose";

import { HttpError } from "../middleware/errors.ts";
import type { Route } from "../route.ts";

const PING_TIMEOUT_MS = 2000;
/** How long the platform waits for the first healthy answer (.github/workflows/release.yml). */
const STARTUP_MS = 60_000;

/** True when the connection is up, the database answers a ping and its indexes exist (#356). */
async function databaseIsReady(indexesExist: () => Promise<void>): Promise<boolean> {
	const db = mongoose.connection.db;
	if (mongoose.connection.readyState !== 1 || !db) return false;
	let timer: NodeJS.Timeout | undefined;
	try {
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error("ping timed out")), PING_TIMEOUT_MS);
		});
		await Promise.race([Promise.all([db.admin().ping(), indexesExist()]), timeout]);
		return true;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

export function register(route: Route, indexesExist: () => Promise<void>): void {
	const startedAt = Date.now();
	let wasReady = false;
	route(endpoints.health, async () => {
		if (!(await databaseIsReady(indexesExist))) {
			const error = new HttpError(503, "unavailable", "Database unavailable");
			// The platform asks from the start on, while the server still connects
			error.isExpected = !wasReady && Date.now() - startedAt < STARTUP_MS;
			throw error;
		}
		wasReady = true;
		return { status: "ok" as const };
	});
}
