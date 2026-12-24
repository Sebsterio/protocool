// Reads and writes a cell's entry as a whole, as another tab or device does. Tests only: the Entry modal writes the parts
// that the user changed (`updateEntryParts` in `@/data/entries.ts`).
import { db } from "@/data/db.ts";
import type { AppDatabase } from "@/data/db.ts";
import { readEntry, restoreEntries, updateEntry } from "@/data/entries.ts";
import type { EntryStamp } from "@/data/entries.ts";
import type { EntryData } from "@app/shared";

/** Saves through the app's own write, over whatever the cell holds; `null` deletes the entry. */
export async function saveEntry(
	date: string,
	targetId: string,
	data: EntryData | null,
	database: AppDatabase = db
): Promise<void> {
	const empty = { date, targetId, details: [], level: null };
	await updateEntry(date, targetId, () => data ?? empty, database);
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
