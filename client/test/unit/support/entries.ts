// Reads and writes a cell's entry without the version that the app compares (M-24), as another tab or device does. Tests
// only: the app passes the stamp it read (`@/data/entries.ts`).
import { db } from "@/data/db.ts";
import type { AppDatabase } from "@/data/db.ts";
import { readEntry, restoreEntries, saveEntry as saveOver } from "@/data/entries.ts";
import type { EntryStamp } from "@/data/entries.ts";
import type { EntryData } from "@app/shared";

/** Saves through the app's own save, over whatever the cell holds; `null` deletes the entry. */
export async function saveEntry(
	date: string,
	targetId: string,
	data: EntryData | null,
	database: AppDatabase = db
): Promise<void> {
	let { stamp } = await readEntry(date, targetId, database);
	for (;;) {
		const result = await saveOver(date, targetId, data, stamp, database);
		if (result.status !== "changed") return;
		stamp = result.stamp;
	}
}

/** The app's Undo for one cell. */
export const restoreEntry = (
	date: string,
	targetId: string,
	entry: EntryData | null,
	stamp: EntryStamp,
	database: AppDatabase = db
) => restoreEntries([{ date, targetId, entry, stamp }], database);

/** The cell's entry, or undefined when there is none. */
export const getEntry = async (date: string, targetId: string, database: AppDatabase = db) =>
	(await readEntry(date, targetId, database)).entry;
