import { db, outboxKey } from "./db.ts";
import type { AppDatabase, RecordType } from "./db.ts";
import { isStill } from "./device.ts";
import type { Device } from "./device.ts";
import { noteGuestStarterIn } from "./guest-starter.ts";
import { OtherAccount, getMeta, setMeta, setMode } from "./meta.ts";

/**
 * Sign-in: queues every record (tombstones too) with its own stamp, so the next sync pushes everything and the
 * server's last-write-wins merges it, and resets the cursor so the next pull starts from the beginning.
 */
export const enqueueAll = (database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		const types = [
			"protocol",
			"entry",
			"settings",
			"archivedTarget",
		] as const satisfies RecordType[];
		for (const type of types) {
			const rows = await database.recordTables[type].toArray();
			await database.outbox.bulkPut(
				rows.map((row) => ({ key: outboxKey(type, row.id), type, id: row.id, hlc: row.hlc }))
			);
		}
		await setMeta("cursor", 0, database);
	});

/**
 * The server was restored from a backup (#338): it may have lost anything this device has sent. So everything is queued
 * again, and the next pull starts from the beginning. The marks that name a revision are from before, so they go.
 */
export async function startOverIn(epoch: string, database: AppDatabase): Promise<void> {
	await enqueueAll(database);
	for (const table of Object.values(database.recordTables))
		await table
			.filter((record) => record.answeredAfter !== undefined)
			.modify((record) => {
				delete record.answeredAfter;
			});
	await setMeta("epoch", epoch, database);
}

/**
 * Joins the device's data to this account: queues all of it (`enqueueAll`) and records the owner. Returns false, and
 * changes nothing, when it is another account's by now. One transaction, so two tabs that sign in at once can't both
 * take a guest's data (#222).
 */
export const joinDevice = (userId: string, database: AppDatabase = db): Promise<boolean> =>
	database.transaction("rw", database.allTables, async () => {
		const owner = await getMeta("accountId", database);
		if (owner && owner !== userId) return false;
		if (!owner) await noteGuestStarterIn(database);
		await enqueueAll(database);
		await setMode("account", database);
		await setMeta("accountId", userId, database);
		return true;
	});

/**
 * "Continue as guest": the device's data, whoever's it is, is used without an account from here on. `device` is what the
 * user chose it for; when another tab has changed it since, this throws and changes nothing (#222).
 */
export const startGuest = (device: Device, database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.meta, async () => {
		if (!(await isStill(device, database))) throw new OtherAccount();
		await setMode("guest", database);
	});

/** Removes the keys the old redux-persist store left in localStorage (ADR 0013: no data migration). */
export function removeLegacyStorage(): void {
	try {
		localStorage.removeItem("persist:root");
		localStorage.removeItem("persist:programs");
	} catch {
		// The browser stores nothing for this site, so there is nothing to remove.
	}
}
