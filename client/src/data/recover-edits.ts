// Stores the edits that an earlier page left behind (`unsaved-edits.ts`, #437). Loaded only when there are any
// (`containers/pages.ts`).
import { parseHlc } from "@app/shared";
import Dexie from "dexie";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { replaceParts } from "./entries.ts";
import type { CellId } from "./entries.ts";
import { getMeta, readGeneration } from "./meta.ts";
import { listSavedProtocols } from "./protocols.ts";
import { forgetUnsaved, unsavedKeys } from "./unsaved-edits.ts";
import type { UnsavedEdits } from "./unsaved-edits.ts";
import { write } from "./write.ts";

/**
 * Stores such edits at a later start (#437). They count as made when the page went away, so an edit that another device
 * has made since wins over them (M-26). The level is no exception here: it was chosen before whatever has replaced it.
 * Does nothing when the device holds other data by now, or the target is gone with its data (P-21).
 */
const recoverEntryParts = (
	{ generation, at, seen, edits, expected, ...cell }: UnsavedEdits,
	database: AppDatabase
): Promise<void> =>
	write(
		database,
		async () => {
			if ((await readGeneration(database)) !== generation) return;
			if (!(await isTargetKept(database, cell.targetId))) return;
			if (await isOvertaken(database, cell, { generation, at, seen })) return;
			await replaceParts(database, cell, edits, expected, { at });
		},
		null
	);

/**
 * Whether the cell holds a version that another device made after the page went away, which a sync has brought by now
 * (M-26). A version that the modal knew is none, whatever its time: that device's clock may be fast.
 */
async function isOvertaken(
	database: AppDatabase,
	cell: CellId,
	{ generation, at, seen }: Pick<UnsavedEdits, "generation" | "at" | "seen">
) {
	const row = await database.entries.get(`${cell.date}:${cell.targetId}`);
	// Only this device's own versions have `stampedAs`
	if (!row || row.stampedAs || row.hlc === seen) return false;
	const { wall, node } = parseHlc(row.hlc);
	// The generation is the device's first node id, which `setClockBack` replaces
	return wall > at && node !== generation && node !== (await getMeta("node", database));
}

/** Whether a saved protocol holds the target, or it was archived with its entries (ADR 0039). */
async function isTargetKept(database: AppDatabase, targetId: string): Promise<boolean> {
	const protocols = await listSavedProtocols(database);
	if (protocols.some(({ targets }) => targets.some(({ id }) => id === targetId))) return true;
	const archived = await database.archivedTargets.get(targetId);
	return !!archived && !archived.deleted;
}

const parse = (key: string): UnsavedEdits | null => {
	try {
		return JSON.parse(localStorage.getItem(key) ?? "null");
	} catch {
		return null;
	}
};

/**
 * Stores what the last pages couldn't, in the order in which they went away. Edits of data or of a target that is gone, and
 * of a part that has changed since, are dropped: nobody is there to ask (A-22). So is an item that can't be read or stored,
 * such as one from another version of the app. Only when the database fails do they stay, for the next start.
 */
export async function recoverUnsaved(database: AppDatabase = db): Promise<void> {
	const items = unsavedKeys().map((key) => ({ key, unsaved: parse(key) }));
	items.sort((a, b) => (a.unsaved?.at ?? 0) - (b.unsaved?.at ?? 0));
	for (const { key, unsaved } of items) {
		try {
			if (unsaved) await recoverEntryParts(unsaved, database);
		} catch (error) {
			// Dexie passes on the browser's errors that it doesn't know
			if (error instanceof Dexie.DexieError || error instanceof DOMException) continue;
		}
		forgetUnsaved(key);
	}
}
