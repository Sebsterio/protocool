import type { EntryData, Hlc, Line } from "@app/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { ENTRY_PARTS, isEmptyEntry, isSamePart, partsOf } from "./entry-utils.ts";
import type { EntryCopy, EntryPart, EntryParts, SkippedValues } from "./entry-utils.ts";
import { getMeta } from "./meta.ts";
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
 * What a write did. `written`: `stamp` is the new version's, and `replaced` the entry that the cell held until then, read in
 * the same transaction (none: it was empty).
 */
type Written = { status: "written"; stamp: NonNullable<EntryStamp>; replaced?: EntryData };
type WriteResult = Written | { status: "nothing-to-write" };

/** An entry just deleted, as it was then, and the stamp of the deletion, which Undo expects to find (M-17). */
export interface Deletion {
	entry: EntryData;
	stamp: EntryStamp;
}

/** Reads the cell of one target on one local date, with the stamp of its version. */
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
	replaced: EntryData | undefined,
	at?: number
): Promise<Written> {
	const hlc = await putEntry(database, date, targetId, entry, at);
	return { status: "written", stamp: { hlc, deleted: !entry }, replaced };
}

/** What Undo puts back in a cell (null empties it), over the write that left `stamp`. */
export interface CellUndo {
	date: string;
	targetId: string;
	entry: EntryData | null;
	stamp: EntryStamp;
}

/**
 * Undo: puts back what the cells of one write held before it: all of them or none (D-8). Anything newer than
 * that write in one of them stops it, also another deletion (M-17, D-6).
 */
export const restoreEntries = (
	cells: CellUndo[],
	database: AppDatabase = db
): Promise<{ status: "written" | "changed" }> =>
	write(database, async () => {
		const found = [];
		for (const cell of cells) {
			const { date, targetId } = cell;
			const read = await readEntry(date, targetId, database);
			if (!isSameVersion(read.stamp, cell.stamp)) return { status: "changed" };
			found.push({ date, targetId, read, entry: storedForm(date, targetId, cell.entry) });
		}
		for (const { date, targetId, read, entry } of found) {
			if (!entry && !holdsEntry(read.stamp)) continue;
			await replaceEntry(database, date, targetId, entry, read.entry);
		}
		return { status: "written" };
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
): Promise<WriteResult> =>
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

/** What `updateEntryParts` found in the cell, and what it left there. */
export interface PartsResult {
	before: EntryRead;
	/** The same as `before` when nothing was written. */
	after: EntryRead;
	/** The parts that it didn't write, because the cell holds another version of them than expected. */
	conflicts: EntryPart[];
}

/**
 * Writes some parts of the cell's entry, over the entry as it is now, so the other parts keep what they hold (M-30). A part
 * that is no longer as `expected` stays as it is, unless it already holds what would be written. The level is always
 * written (M-24). All in one transaction, so no other tab or sync can get between the comparison and the write.
 *
 * `generation` is the data the edits were made on (`shownGeneration`).
 */
export const updateEntryParts = (
	cell: CellId,
	edits: Partial<EntryParts>,
	expected: EntryParts,
	generation?: string,
	database: AppDatabase = db
): Promise<PartsResult> =>
	write(
		database,
		() => replaceParts(database, cell, edits, [expected], { always: ["level"] }),
		generation
	);

/** Edits that a page couldn't store before it went away (`unsaved-edits.ts`). */
export interface UnsavedEdits extends CellId {
	/** The data that the edits were made on (`shownGeneration`). */
	generation: string;
	/** When the page went away, in Unix ms. */
	at: number;
	/** Only the edited parts. */
	edits: Partial<EntryParts>;
	/** The versions that the edits may replace: what the modal knew, and what it was writing just then, if anything. */
	expected: EntryParts[];
}

/**
 * Stores such edits at a later start (#437). They count as made when the page went away, so an edit that another device
 * has made since wins over them (M-26). The level is no exception here: it was chosen before whatever has replaced it.
 * Does nothing when the device holds other data by now, or the target is gone with its data (P-21).
 */
export const recoverEntryParts = (
	{ generation, at, edits, expected, ...cell }: UnsavedEdits,
	database: AppDatabase = db
): Promise<void> =>
	write(
		database,
		async () => {
			if ((await getMeta("node", database)) !== generation) return;
			if (!(await isTargetKept(database, cell.targetId))) return;
			await replaceParts(database, cell, edits, expected, { at });
		},
		null
	);

/** Whether a saved protocol holds the target, or it was archived with its entries (ADR 0039). */
async function isTargetKept(database: AppDatabase, targetId: string): Promise<boolean> {
	const protocols = await listSavedProtocols(database);
	if (protocols.some(({ targets }) => targets.some(({ id }) => id === targetId))) return true;
	const archived = await database.archivedTargets.get(targetId);
	return !!archived && !archived.deleted;
}

/**
 * Only inside `write`. `expected`: the versions of a part that an edit may replace. `always`: the parts that are written
 * whatever the cell holds. `at`: when the edits were made, if that was before now.
 */
async function replaceParts(
	database: AppDatabase,
	{ date, targetId }: CellId,
	edits: Partial<EntryParts>,
	expected: EntryParts[],
	{ always = [], at }: { always?: EntryPart[]; at?: number }
): Promise<PartsResult> {
	const before = await readEntry(date, targetId, database);
	const found = partsOf(before.entry);
	const wanted = { ...found, ...edits };
	const edited = ENTRY_PARTS.filter((part) => !isSamePart(part, wanted, found));
	const conflicts = edited.filter(
		(part) =>
			!always.includes(part) && !expected.some((version) => isSamePart(part, found, version))
	);
	if (edited.length === conflicts.length) return { before, after: before, conflicts };
	const kept = Object.fromEntries(conflicts.map((part) => [part, found[part]]));
	const entry = storedForm(date, targetId, {
		...(before.entry ?? { date, targetId }),
		...wanted,
		...kept,
	});
	const { stamp } = await replaceEntry(database, date, targetId, entry, before.entry, at);
	return { before, after: { entry: entry ?? undefined, stamp }, conflicts };
}

/**
 * What copying or moving an entry did. `gone`: the source holds no entry any more. `occupied`: the destination holds
 * an entry that the user hasn't agreed to replace. `empty`: the copy would hold nothing, because its lines lost their
 * values, or without `hadLines`, because its level can't be planned (D-4). Only `written` changed anything.
 */
export type TransferResult =
	| { status: "gone" }
	| { status: "occupied"; destination: CellRead }
	| { status: "empty"; source: Target; destination: Target; hadLines: boolean }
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
		if (!entry || hasLostAll) {
			return { status: "empty", ...targets, hadLines: moved.details.length > 0 };
		}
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

/** The cell as it is now, live; undefined while it loads. */
export const useEntryRead = (date: string, targetId: string): EntryRead | undefined =>
	useLiveQuery(() => readEntry(date, targetId), [date, targetId]);

/** After its dates change, it returns the earlier dates' entries until the new ones have loaded. */
export const useEntries = (fromDate: string, toDate: string) =>
	useLiveQuery(() => listEntries(fromDate, toDate), [fromDate, toDate]);

/** The live entries of one day; undefined while they load, also after `date` changes. */
export const useDayEntries = (date: string): EntryData[] | undefined => {
	const read = useLiveQuery(async () => ({ date, entries: await listEntries(date, date) }), [date]);
	return read?.date === date ? read.entries : undefined;
};
