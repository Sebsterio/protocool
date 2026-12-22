import { endpoints } from "@app/shared";
import mongoose from "mongoose";

import { HttpError } from "../middleware/errors.ts";
import type { Route } from "../route.ts";

const PING_TIMEOUT_MS = 2000;

/** True when the connection is up and the database answers a ping. */
async function databaseIsUp(): Promise<boolean> {
	const db = mongoose.connection.db;
	if (mongoose.connection.readyState !== 1 || !db) return false;
	let timer: NodeJS.Timeout | undefined;
	try {
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error("ping timed out")), PING_TIMEOUT_MS);
		});
		await Promise.race([db.admin().ping(), timeout]);
		return true;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

export function register(route: Route): void {
	route(endpoints.health, async () => {
		if (!(await databaseIsUp())) throw new HttpError(503, "unavailable", "Database unavailable");
		return { status: "ok" as const };
	});
}
