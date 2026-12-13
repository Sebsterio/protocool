import { db, outboxKey } from "./db.ts";
import type { AppDatabase, RecordType } from "./db.ts";
import { setMeta } from "./meta.ts";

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

/** Removes the keys the old redux-persist store left in localStorage (ADR 0013: no data migration). */
export function removeLegacyStorage(storage: Pick<Storage, "removeItem"> = localStorage): void {
	storage.removeItem("persist:root");
	storage.removeItem("persist:programs");
}
