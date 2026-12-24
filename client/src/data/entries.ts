import type { EntryData, Hlc, Line } from "@app/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { isEmptyEntry } from "./entry-utils.ts";
import type { EntryCopy, SkippedValues } from "./entry-utils.ts";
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

/** What Undo puts back in a cell (null empties it), over the write that left `stamp`. */
export interface CellUndo {
	date: string;
	targetId: string;
	entry: EntryData | null;
	stamp: EntryStamp;
}

/**
 * Undo: puts back what the cells of one write held before it: all of them or none (D-8). Stricter than `saveEntry`:
 * anything newer than that write in one of them stops it, also another deletion (M-17, D-6). Returns the cells that it
 * wrote, with their new stamps.
 */
export const restoreEntries = (
	cells: CellUndo[],
	database: AppDatabase = db
): Promise<{ status: "written"; cells: CellUndo[] } | { status: "changed" }> =>
	write(database, async () => {
		const found = [];
		for (const cell of cells) {
			const { date, targetId } = cell;
			const read = await readEntry(date, targetId, database);
			if (!isSameVersion(read.stamp, cell.stamp)) return { status: "changed" };
			found.push({ date, targetId, read, entry: storedForm(date, targetId, cell.entry) });
		}
		const written: CellUndo[] = [];
		for (const { date, targetId, read, entry } of found) {
			if (!entry && !holdsEntry(read.stamp)) continue;
			const { stamp } = await replaceEntry(database, date, targetId, entry, read.entry);
			written.push({ date, targetId, entry, stamp });
		}
		return { status: "written", cells: written };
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

interface CellId {
	date: string;
	targetId: string;
}

/**
 * What copying or moving an entry did. `gone`: the source holds no entry any more. `occupied`: the destination holds an
 * entry that the user hasn't agreed to replace. `empty`: the copy would hold nothing. Only `written` changed anything.
 */
export type TransferResult =
	| { status: "gone" }
	| { status: "occupied"; destination: CellRead }
	| { status: "empty"; source: Target; destination: Target }
	| {
			status: "written";
			source: Target;
			destination: Target;
			skipped: SkippedValues[];
			undo: CellUndo[];
	  };

interface TransferOptions {
	/** Also empties the source, in the same step. */
	isMove: boolean;
	/** The version of the destination's entry that the user agreed to replace. */
	replacing: EntryStamp;
	/** The copy for the destination, from the source as the write finds it. */
	copy: (source: CellRead & { entry: EntryData }, destination: Target) => EntryCopy;
}

/** Copies or moves the entry of one cell to another, as both cells are now, in one write (D-7, D-8). */
export const transferEntry = (
	from: CellId,
	to: CellId,
	{ isMove, replacing, copy }: TransferOptions,
	database: AppDatabase = db
): Promise<TransferResult> =>
	write(database, async () => {
		if (isMove && from.targetId !== to.targetId)
			throw new Error("An entry can only move within its target's row.");
		const { entry: moved, ...source } = await readCell(from.date, from.targetId, database);
		if (!moved) return { status: "gone" };
		const destination = await readCell(to.date, to.targetId, database);
		const targets = { source: source.target, destination: destination.target };

		const { skipped, ...copied } = copy({ ...source, entry: moved }, destination.target);
		const { date, targetId } = to;
		const entry = storedForm(date, targetId, { ...copied, date, targetId });
		// Lines that have lost all their values are worth nothing either
		const hasValues = (line: Line) => Object.keys(line.values).length > 0;
		const hasLostAll =
			!!entry &&
			moved.details.some(hasValues) &&
			isEmptyEntry({ ...entry, details: entry.details.filter(hasValues) });
		if (!entry || hasLostAll) return { status: "empty", ...targets };
		if (destination.entry && !isSameVersion(destination.stamp, replacing))
			return { status: "occupied", destination };
		const { stamp } = await replaceEntry(database, date, targetId, entry, destination.entry);
		const undo: CellUndo[] = [{ date, targetId, entry: destination.entry ?? null, stamp }];
		if (isMove) {
			const left = await replaceEntry(database, from.date, from.targetId, null, moved);
			undo.push({ date: from.date, targetId: from.targetId, entry: moved, stamp: left.stamp });
		}
		return { status: "written", ...targets, skipped, undo };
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
