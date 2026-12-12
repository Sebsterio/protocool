import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";

/**
 * Empties every table (the node id too). Only for `clearLocalData` in `@/sync/sync-service.ts`, which pauses sync
 * first; ESLint keeps every other folder from importing this file (ADR 0034).
 */
export const emptyTables = (database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		for (const table of database.allTables) await table.clear();
	});
