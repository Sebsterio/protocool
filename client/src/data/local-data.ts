import { db, outboxKey } from "./db.ts";
import type { AppDatabase, RecordType } from "./db.ts";
import { getMeta, setMeta, setMode } from "./meta.ts";

/**
 * Sign-in: queues every record (tombstones too) with its own stamp, so the next sync pushes everything and the
 * server's last-write-wins merges it, and resets the cursor so the next pull starts from the beginning.
 */
export const enqueueAll = (database: AppDatabase = db): Promise<void> =>
	database.transaction("rw", database.allTables, async () => {
		for (const type of ["protocol", "entry", "settings"] as const satisfies RecordType[]) {
			const rows = await database.recordTables[type].toArray();
			await database.outbox.bulkPut(
				rows.map((row) => ({ key: outboxKey(type, row.id), type, id: row.id, hlc: row.hlc }))
			);
		}
		await setMeta("cursor", 0, database);
	});

/**
 * Joins the device's data to this account: queues all of it (`enqueueAll`) and records the owner. Returns false, and
 * changes nothing, when it is another account's by now. One transaction, so two tabs that sign in at once can't both
 * take a guest's data (#222).
 */
export const joinDevice = (userId: string, database: AppDatabase = db): Promise<boolean> =>
	database.transaction("rw", database.allTables, async () => {
		const owner = await getMeta("accountId", database);
		if (owner && owner !== userId) return false;
		await enqueueAll(database);
		await setMode("account", database);
		await setMeta("accountId", userId, database);
		return true;
	});

/** Removes the keys the old redux-persist store left in localStorage (ADR 0013: no data migration). */
export function removeLegacyStorage(storage: Pick<Storage, "removeItem"> = localStorage): void {
	storage.removeItem("persist:root");
	storage.removeItem("persist:programs");
}
