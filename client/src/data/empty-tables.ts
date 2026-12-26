import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { isStill } from "./device.ts";
import type { Device } from "./device.ts";
import { getMode, readGeneration } from "./meta.ts";
import type { Unsent } from "./meta.ts";
import { ensureStarterIn } from "./protocols.ts";
import { forgetAllUnsaved } from "./unsaved-edits.ts";

/**
 * What came of clearing the device:
 * - "cleared";
 * - "replaced": it holds other data by now, which nobody agreed to delete, so nothing was deleted;
 * - "more-unsent": it holds an unsent change the user wasn't told about, so nothing was deleted.
 */
export type ClearResult = "cleared" | "replaced" | "more-unsent";

/** Empties every table (the node id too) and writes the starter protocol again. Inside a transaction over all tables. */
async function resetIn(database: AppDatabase) {
	for (const table of database.allTables) await table.clear();
	await ensureStarterIn(database);
	forgetAllUnsaved();
	database.madeGeneration = await readGeneration(database);
}

/**
 * Logout, account deletion and another user's sign-in: deletes this data, in one transaction. `agreed` is the unsent
 * changes the user agreed to lose ("all": whatever there is); another tab can add one until this transaction starts.
 * Only for `@/sync/sync-service.ts`, which pauses sync first; ESLint keeps every other folder from importing this file
 * (ADR 0034).
 */
export const resetDevice = (
	device: Device,
	agreed: Unsent | "all",
	database: AppDatabase = db
): Promise<ClearResult> =>
	database.transaction("rw", database.allTables, async () => {
		if (!(await isStill(device, database))) return "replaced";
		if (agreed !== "all") {
			const stamps = new Map(agreed.map(({ key, hlc }) => [key, hlc]));
			const unsent = await database.outbox.toArray();
			if (unsent.some(({ key, hlc }) => stamps.get(key) !== hlc)) return "more-unsent";
		}
		await resetIn(database);
		return "cleared";
	});

/**
 * Leave guest mode (A-9): the same, while the device is still in guest mode. `device` is what it held when the user
 * confirmed. When the mode or the data has changed since, it throws and deletes nothing: the user didn't agree to lose
 * what is there now. Only for `leaveGuestMode` in `@/sync/sync-service.ts`.
 */
export const resetGuestDevice = (device: Device, database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		if ((await getMode(database)) !== "guest" || !(await isStill(device, database)))
			throw new Error("Nothing was deleted: the account on this device changed meanwhile.");
		await resetIn(database);
	});
