import type { EntryData, Hlc } from "@app/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { isEmptyEntry } from "./entry-utils.ts";
import type { Target } from "./protocol-targets.ts";
import { listSavedProtocols } from "./protocols.ts";
import { putEntry, write } from "./write.ts";

/**
 * What a cell stores for `data`: the entry without whitespace-only notes (notes with text are kept as typed), or null when
 * that leaves it empty, because an empty entry is never stored (M-22).
 */
function storedForm(date: string, targetId: string, data: EntryData | null): EntryData | null {
	// Checked for an empty entry too, which deletes and wouldn't reach putEntry's own check
	if (data && (data.date !== date || data.targetId !== targetId))
		throw new Error(
			`An entry for ${data.date}:${data.targetId} can't be saved as ${date}:${targetId}.`
		);
	if (!data || isEmptyEntry(data)) return null;
	const entry = { ...data };
	if (!entry.notes?.trim()) delete entry.notes;
	return entry;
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

/** What one click on a cell found: its entry, and the target as its protocol held it then. */
export interface CellRead extends EntryRead {
	target: Target;
}

/**
 * What a save did. `written`: `stamp` is the new version's, and `replaced` the entry that the cell held until then, read in
 * the same transaction (none: it was empty). `changed`: it wrote nothing, because the cell holds another version than
 * expected: `stamp`.
 */
export type SaveResult =
	| { status: "written"; stamp: NonNullable<EntryStamp>; replaced?: EntryData }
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
	const stamp = { hlc: row.stampedAs ?? row.hlc, deleted: row.deleted };
	return row.deleted ? { stamp } : { entry: row.data, stamp };
}

/**
 * Reads a cell that is about to be opened: its entry, and the target, whose metrics and levels the Entry modal needs.
 * Throws when no saved protocol holds the target any more.
 */
export async function readCell(
	date: string,
	targetId: string,
	database: AppDatabase = db
): Promise<CellRead> {
	const [protocols, entry] = await Promise.all([
		listSavedProtocols(database),
		readEntry(date, targetId, database),
	]);
	// A target belongs to one protocol (ADR 0033)
	const target = protocols.flatMap((p) => p.targets).find((t) => t.id === targetId);
	if (!target) throw new Error("This target was removed in another tab or on another device.");
	return { ...entry, target };
}

const holdsEntry = (stamp: EntryStamp) => !!stamp && !stamp.deleted;
const isSameVersion = (a: EntryStamp, b: EntryStamp) => a?.hlc === b?.hlc;

/** Writes the cell, with null as a tombstone, over `replaced`. Only inside `write`. */
async function replaceEntry(
	database: AppDatabase,
	date: string,
	targetId: string,
	entry: EntryData | null,
	replaced: EntryData | undefined
): Promise<Extract<SaveResult, { status: "written" }>> {
	const hlc = await putEntry(database, date, targetId, entry);
	return { status: "written", stamp: { hlc, deleted: !entry }, replaced };
}

/**
 * Saves the entry of one target on one local date (`YYYY-MM-DD`) over the version `expected`; `null` empties the cell.
 * When the cell holds another version by now, it writes nothing and returns that one's stamp: saving again with that
 * stamp overwrites it (M-24). The comparison and the write are one transaction, so no other tab or sync can get between
 * them.
 *
 * - An empty entry deletes the cell's entry (M-22). When there is none to delete, because the cell was empty as expected
 *   or is by now, there is nothing to write, whatever the stamps say (M-24).
 * - A cell that was empty as expected and is empty now counts as unchanged, whatever the stamps say: there is nothing to
 *   overwrite.
 */
export const saveEntry = (
	date: string,
	targetId: string,
	data: EntryData | null,
	expected: EntryStamp,
	database: AppDatabase = db
): Promise<SaveResult> =>
	write(database, async () => {
		const entry = storedForm(date, targetId, data);
		const { entry: replaced, stamp } = await readEntry(date, targetId, database);
		const wasEmpty = !holdsEntry(expected);
		const isEmpty = !holdsEntry(stamp);
		if (!entry && (wasEmpty || isEmpty)) return { status: "nothing-to-write" };
		if (!(wasEmpty && isEmpty) && !isSameVersion(stamp, expected))
			return { status: "changed", stamp };
		return replaceEntry(database, date, targetId, entry, replaced);
	});

/**
 * Undo: puts back what a cell held before the write that left the stamp `expected`; `null` empties it. Stricter than
 * `saveEntry`: anything newer than that write stops it, also another deletion (M-17, D-6).
 */
export const restoreEntry = (
	date: string,
	targetId: string,
	data: EntryData | null,
	expected: EntryStamp,
	database: AppDatabase = db
): Promise<SaveResult> =>
	write(database, async () => {
		const entry = storedForm(date, targetId, data);
		const { entry: replaced, stamp } = await readEntry(date, targetId, database);
		if (!isSameVersion(stamp, expected)) return { status: "changed", stamp };
		if (!entry && !holdsEntry(stamp)) return { status: "nothing-to-write" };
		return replaceEntry(database, date, targetId, entry, replaced);
	});

/**
 * Changes the cell's entry as it is now, and not as the user saw it, so nothing is lost and it never asks (Q-11).
 * `change` gets an entry that holds nothing for an empty cell, and returns null when there is nothing to change.
 */
export const updateEntry = (
	date: string,
	targetId: string,
	change: (entry: EntryData) => EntryData | null,
	database: AppDatabase = db
): Promise<Exclude<SaveResult, { status: "changed" }>> =>
	write(database, async () => {
		const { entry: replaced } = await readEntry(date, targetId, database);
		const changed = change(replaced ?? { date, targetId, details: [], level: null });
		const entry = storedForm(date, targetId, changed);
		if (!changed || (!entry && !replaced)) return { status: "nothing-to-write" };
		return replaceEntry(database, date, targetId, entry, replaced);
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

/** After its dates change, it returns the earlier dates' entries until the new ones have loaded. */
export const useEntries = (fromDate: string, toDate: string) =>
	useLiveQuery(() => listEntries(fromDate, toDate), [fromDate, toDate]);

/** The live entries of one day; undefined while they load, also after `date` changes. */
export const useDayEntries = (date: string): EntryData[] | undefined => {
	const read = useLiveQuery(async () => ({ date, entries: await listEntries(date, date) }), [date]);
	return read?.date === date ? read.entries : undefined;
};
