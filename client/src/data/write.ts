// The write path. Every write is one read-write transaction over all tables that:
//   1. reads `meta.clock` and computes the next stamp (`nextHlc`),
//   2. writes the record with that stamp,
//   3. writes the outbox entry (replacing an older pending change of the record),
//   4. writes the new `meta.clock`.
// Stamping inside the transaction is what keeps one node's stamps increasing across browser tabs: IndexedDB runs
// overlapping read-write transactions one after the other, also across tabs, so each one reads the clock the previous
// one left. A clock held in memory per tab would hand out the same stamp twice.
import {
	ArchivedTargetData,
	EntryData,
	ProtocolData,
	SettingsData,
	formatHlc,
	nextHlc,
} from "@app/shared";
import type { Hlc } from "@app/shared";

import { outboxKey } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { getMeta, nodeIn, readGeneration, setMeta } from "./meta.ts";

/** The next stamp, for a change made at `at`; stores it as the clock. Only inside a `write` transaction. */
async function stamp(database: AppDatabase, at = Date.now()): Promise<Hlc> {
	const node = await nodeIn(database);
	const hlc = nextHlc((await getMeta("clock", database)) ?? null, node, at);
	await setMeta("clock", hlc, database);
	return hlc;
}

/**
 * The stamp of a default (the starter protocol, the default settings): the lowest there is, for this node, and the
 * clock isn't advanced. Any real edit on any device is newer, so a default can't overwrite an account's own record
 * when it is pushed; it still reaches the server of a brand-new account. A record that already exists (a real stamp,
 * maybe a tombstone) keeps getting real stamps, so it isn't turned back into a default.
 */
async function stampFor(database: AppDatabase, isDefault: boolean, exists: boolean): Promise<Hlc> {
	if (!isDefault || exists) return stamp(database);
	return formatHlc({ wall: 0, counter: 0, node: await nodeIn(database) });
}

/**
 * Checks data against the shared schema before it is written: the server refuses anything else, and a record it
 * refuses can't sync. A failure is a normal error for the caller to show. Returns the parsed data.
 */
function valid<T>(
	schema: {
		safeParse: (data: unknown) =>
			| { success: true; data: T }
			| {
					success: false;
					error: { issues: { path: PropertyKey[]; message: string }[] };
			  };
	},
	data: unknown
): T {
	const result = schema.safeParse(data);
	if (result.success) return result.data;
	const issue = result.error.issues[0];
	throw new Error(
		`That can't be saved: ${issue ? `${issue.path.join(".")} ${issue.message}`.trim() : "invalid data"}`
	);
}

/** Writes or (with `data` null) deletes a protocol record. Only inside `write`. */
export async function putProtocol(
	database: AppDatabase,
	id: string,
	data: ProtocolData | null,
	options: { isDefault?: boolean } = {}
) {
	const checked = data ? valid<ProtocolData>(ProtocolData, data) : null;
	const hlc = await stampFor(database, !!options.isDefault, !!(await database.protocols.get(id)));
	await database.protocols.put(
		checked ? { id, hlc, deleted: false, data: checked } : { id, hlc, deleted: true }
	);
	await database.outbox.put({ key: outboxKey("protocol", id), type: "protocol", id, hlc });
}

/** Writes the settings record. Only inside `write`. */
export async function putSettings(
	database: AppDatabase,
	data: SettingsData,
	options: { isDefault?: boolean } = {}
) {
	const checked = valid<SettingsData>(SettingsData, data);
	const hlc = await stampFor(
		database,
		!!options.isDefault,
		!!(await database.settings.get("settings"))
	);
	await database.settings.put({ id: "settings", hlc, deleted: false, data: checked });
	await database.outbox.put({
		key: outboxKey("settings", "settings"),
		type: "settings",
		id: "settings",
		hlc,
	});
}

/**
 * Writes or (with `data` null) deletes an entry record, and returns its new stamp. `at`: when the change was made, if that
 * was before now. Only inside `write`.
 */
export async function putEntry(
	database: AppDatabase,
	date: string,
	targetId: string,
	data: EntryData | null,
	at?: number
): Promise<Hlc> {
	const id = `${date}:${targetId}`;
	// The id is the entry's natural key: a mismatch would store it under the wrong key, which the server refuses
	if (data && (data.date !== date || data.targetId !== targetId))
		throw new Error(`An entry for ${data.date}:${data.targetId} can't be stored as ${id}.`);
	const checked = data ? valid<EntryData>(EntryData, data) : null;
	const hlc = await stamp(database, at);
	if (checked && !(await getMeta("welcomeEnded", database)))
		await setMeta("welcomeEnded", true, database);
	await database.entries.put(
		checked
			? { id, hlc, deleted: false, data: checked, date, targetId }
			: { id, hlc, deleted: true, date, targetId }
	);
	await database.outbox.put({ key: outboxKey("entry", id), type: "entry", id, hlc });
	return hlc;
}

/**
 * Writes or (with `data` null) deletes the record of an archived target (ADR 0039). A deletion is written also when there
 * is no record here: another device may have archived the target. Only inside `write`.
 */
export async function putArchivedTarget(
	database: AppDatabase,
	targetId: string,
	data: ArchivedTargetData | null
) {
	if (data && data.target.id !== targetId)
		throw new Error(`The target ${data.target.id} can't be archived as ${targetId}.`);
	const checked = data ? valid<ArchivedTargetData>(ArchivedTargetData, data) : null;
	const hlc = await stamp(database);
	await database.archivedTargets.put(
		checked
			? { id: targetId, hlc, deleted: false, data: checked }
			: { id: targetId, hlc, deleted: true }
	);
	await database.outbox.put({
		key: outboxKey("archivedTarget", targetId),
		type: "archivedTarget",
		id: targetId,
		hlc,
	});
}

/** Asks the browser for persistent storage once per database (the first local write); a refusal is fine. */
async function askForPersistentStorage(database: AppDatabase) {
	const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
	if (typeof storage?.persist !== "function") return;
	const firstTime = await database.transaction("rw", database.meta, async () => {
		if (await getMeta("persistAsked", database)) return false;
		await setMeta("persistAsked", true, database);
		return true;
	});
	if (firstTime) await storage.persist();
}

let afterWrite: (() => void) | undefined;

/**
 * Sets the one callback that `write` calls after its transaction has committed. The sync service sets it when it starts;
 * a write before that only waits in the outbox, which the first sync sends.
 */
export function setAfterWrite(callback: () => void) {
	afterWrite = callback;
}

/**
 * Runs `fn` as one write transaction, then calls the `setAfterWrite` callback and asks for persistent storage.
 *
 * What the user edits belongs to the data this tab shows. When another tab has replaced that data since, `write` throws
 * and writes nothing, so an old draft or Undo can't reach the next account (#222). `generation` is the data the write
 * is meant for: the one held when `write` is called. A caller that awaits something first passes the one it started
 * with; null is for a write that fits any data.
 */
export async function write<T>(
	database: AppDatabase,
	fn: () => Promise<T>,
	generation: string | null | undefined = database.heldGeneration
): Promise<T> {
	// `async () => fn()`, not `fn`: Dexie commits early when the scope function returns a native promise without being
	// an async function itself (PrematureCommitError), and callers pass plain arrows.
	const result = await database.transaction("rw", database.allTables, async () => {
		if (generation && (await readGeneration(database)) !== generation)
			throw new Error("Nothing was saved: the data on this device was cleared in another tab.");
		return fn();
	});
	afterWrite?.();
	// Best effort and not awaited: it must neither delay nor fail the write.
	void askForPersistentStorage(database).catch(() => undefined);
	return result;
}
