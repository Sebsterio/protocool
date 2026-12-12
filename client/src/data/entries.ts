import type { EntryData, Hlc } from "@workout-optimizer/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { isEmptyEntry } from "./entry-utils.ts";
import { putEntry, write } from "./write.ts";

/** The entry without whitespace-only notes (M-22); notes with text are kept as typed. */
function withoutBlankNotes(data: EntryData): EntryData {
	if (data.notes === undefined || data.notes.trim()) return data;
	const rest = { ...data };
	delete rest.notes;
	return rest;
}

/**
 * Which version of a cell's record was read or written: its stamp, and whether it is a tombstone. Null: there was no
 * record. Every write gives a record a new stamp, so two reads with the same stamp saw the same version.
 */
export type EntryStamp = { hlc: Hlc; deleted: boolean } | null;

/** A cell as one read found it; no `entry` means the cell was empty. */
export interface EntryRead {
	entry?: EntryData;
	stamp: EntryStamp;
}

/** What a save did. `changed`: it wrote nothing, because the cell holds another version than expected: `stamp`. */
export type SaveResult =
	| { status: "written"; stamp: NonNullable<EntryStamp> }
	| { status: "nothing-to-write" }
	| { status: "changed"; stamp: EntryStamp };

/** An entry just deleted, as it was then, and the stamp of the deletion, which Undo expects to find (M-17). */
export interface Deletion {
	entry: EntryData;
	stamp: EntryStamp;
}

/** Reads the cell of one target on one local date, with the stamp that a later save compares. */
export async function readEntry(
	date: string,
	targetId: string,
	database: AppDatabase = db
): Promise<EntryRead> {
	const row = await database.entries.get(`${date}:${targetId}`);
	if (!row) return { stamp: null };
	const stamp = { hlc: row.hlc, deleted: row.deleted };
	return row.deleted ? { stamp } : { entry: row.data, stamp };
}

const holdsEntry = (stamp: EntryStamp) => !!stamp && !stamp.deleted;

/**
 * Saves the entry of one target on one local date (`YYYY-MM-DD`) over the version `expected`; `null` empties the cell.
 * When the cell holds another version by now, it writes nothing and returns that one's stamp: saving again with that
 * stamp overwrites it (M-24), and Undo gives up (M-17). The comparison and the write are one transaction, so no other
 * tab or sync can get between them.
 *
 * An empty entry is never stored (M-22): it deletes the entry. When there is none to delete, because the cell was empty
 * as expected or is by now, there is nothing to write, whatever the stamps say (M-24). Whitespace-only notes are dropped
 * first.
 */
export const saveEntry = (
	date: string,
	targetId: string,
	data: EntryData | null,
	expected: EntryStamp,
	database: AppDatabase = db
): Promise<SaveResult> =>
	write(database, async () => {
		// Checked before the empty case too, which writes a tombstone and wouldn't reach putEntry's own check
		if (data && (data.date !== date || data.targetId !== targetId))
			throw new Error(
				`An entry for ${data.date}:${data.targetId} can't be saved as ${date}:${targetId}.`
			);
		const cleaned = data && withoutBlankNotes(data);
		const entry = cleaned && !isEmptyEntry(cleaned) ? cleaned : null;
		const { stamp } = await readEntry(date, targetId, database);
		if (!entry && !(holdsEntry(stamp) && holdsEntry(expected)))
			return { status: "nothing-to-write" };
		if (stamp?.hlc !== expected?.hlc) return { status: "changed", stamp };
		const hlc = await putEntry(database, date, targetId, entry);
		return { status: "written", stamp: { hlc, deleted: !entry } };
	});

/** Deletes the cell's entry as it is now (M-17). Returns null, and writes nothing, when it is already gone. */
export const deleteEntry = (
	date: string,
	targetId: string,
	database: AppDatabase = db
): Promise<Deletion | null> =>
	write(database, async () => {
		const { entry } = await readEntry(date, targetId, database);
		if (!entry) return null;
		const hlc = await putEntry(database, date, targetId, null);
		return { entry, stamp: { hlc, deleted: true } };
	});

/** The live entries from `fromDate` to `toDate`, both included, by date and then target. */
export async function listEntries(
	fromDate: string,
	toDate: string,
	database: AppDatabase = db
): Promise<EntryData[]> {
	const rows = await database.entries.where("date").between(fromDate, toDate, true, true).toArray();
	return rows
		.filter((row) => !row.deleted)
		.sort((a, b) => a.date.localeCompare(b.date) || a.targetId.localeCompare(b.targetId))
		.flatMap((row) => (row.data ? [row.data] : []));
}

export const useEntries = (fromDate: string, toDate: string) =>
	useLiveQuery(() => listEntries(fromDate, toDate), [fromDate, toDate]);
