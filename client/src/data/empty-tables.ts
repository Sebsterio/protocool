import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { getMeta, getMode } from "./meta.ts";
import { ensureStarterIn } from "./protocols.ts";

/**
 * Empties every table (the node id too). Only for `@/sync/sync-service.ts`, which pauses sync
 * first; ESLint keeps every other folder from importing this file (ADR 0034).
 */
export const emptyTables = (database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		for (const table of database.allTables) await table.clear();
	});

/**
 * Leave guest mode (A-9): empties every table and writes the starter protocol again, in one transaction. `owner` is the
 * account whose data the device held when the user confirmed (undefined: none). When the mode or the owner has changed
 * since, nothing is written: the user didn't agree to lose what is there now. Only for `leaveGuestMode` in
 * `@/sync/sync-service.ts`.
 */
export const resetGuestDevice = (
	owner: string | undefined,
	database: AppDatabase = db
): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		if ((await getMode(database)) !== "guest" || (await getMeta("accountId", database)) !== owner)
			throw new Error("Nothing was deleted: the account on this device changed meanwhile.");
		await emptyTables(database);
		await ensureStarterIn(database);
	});
