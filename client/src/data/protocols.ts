import { DATA_LIMITS } from "@app/shared";
import type { ProtocolData, PublicProtocol } from "@app/shared";
import { useLiveQuery } from "dexie-react-hooks";

import { truncate } from "@/utils/text";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { importedTargetId } from "./ids.ts";
import { OtherAccount, getMeta } from "./meta.ts";
import { COPY_SUFFIX } from "./protocol-targets.ts";
import type { Target } from "./protocol-targets.ts";
import { STARTER_PROTOCOL_ID, starterProtocol } from "./starter-protocol.ts";
import { putArchivedTarget, putEntry, putProtocol, putSettings, write } from "./write.ts";

export type SavedProtocol = ProtocolData & { id: string };

/** A source list holds at most this many sources (P-14). */
const MAX_SOURCES = DATA_LIMITS.sources;

const byName = (a: SavedProtocol, b: SavedProtocol) => a.name.localeCompare(b.name);

/** Saved protocols are the protocol records that aren't tombstones. Call inside a transaction or on its own. */
async function loadSaved(database: AppDatabase): Promise<SavedProtocol[]> {
	const rows = await database.protocols.toArray();
	return rows.flatMap((row) => (!row.deleted && row.data ? [{ id: row.id, ...row.data }] : []));
}

/** The id in the settings record; the starter's when unset. It may name a protocol that no longer exists. */
async function currentIdIn(database: AppDatabase): Promise<string> {
	return (await database.settings.get("settings"))?.data?.currentProtocolId ?? STARTER_PROTOCOL_ID;
}

/**
 * Writes the starter protocol and points the settings at it, unless a protocol is saved. Only inside a transaction over
 * all tables (`write`, or the reset in `empty-tables.ts`).
 */
export async function ensureStarterIn(database: AppDatabase) {
	if ((await loadSaved(database)).length > 0) return;
	// Defaults, not choices: stamped with the floor stamp so they never win over an account's own records
	await putProtocol(database, STARTER_PROTOCOL_ID, starterProtocol, { isDefault: true });
	await putSettings(database, { currentProtocolId: STARTER_PROTOCOL_ID }, { isDefault: true });
}

/**
 * First start, or an account without a protocol: writes the starter protocol. Does nothing otherwise, so it fits
 * whatever data the device holds.
 */
export const ensureStarter = (database: AppDatabase = db) =>
	write(database, () => ensureStarterIn(database), null);

/** Keeps the definition of targets that leave this protocol, for the statistics (P-6, P-21). Only inside `write`. */
export async function archiveTargets(
	database: AppDatabase,
	{ id, name }: Pick<SavedProtocol, "id" | "name">,
	targets: Target[]
) {
	for (const target of targets)
		await putArchivedTarget(database, target.id, { target, protocolId: id, protocolName: name });
}

/**
 * Writes every entry of the given targets as a tombstone (P-6, P-21), and also the record that another device may have
 * archived the target with, so that the later choice wins (ADR 0039). A target belongs to one protocol (ADR 0033), so no
 * other protocol is checked. Only inside `write`.
 */
export async function deleteDataOf(database: AppDatabase, targetIds: Iterable<string>) {
	for (const targetId of new Set(targetIds)) {
		await putArchivedTarget(database, targetId, null);
		const rows = await database.entries.where("targetId").equals(targetId).toArray();
		for (const row of rows) if (!row.deleted) await putEntry(database, row.date, targetId, null);
	}
}

export const setCurrentProtocol = (id: string, database: AppDatabase = db) =>
	write(database, () => putSettings(database, { currentProtocolId: id }));

/**
 * Removes a protocol (a tombstone). If it was the current one, the first remaining protocol by name becomes current;
 * with none left, the starter protocol is written again. Its targets, hidden ones included, are archived, or with
 * `deleteData` (P-6) their entries go too (tombstones). All in one transaction.
 */
export const deleteProtocol = (
	id: string,
	database: AppDatabase = db,
	options: { deleteData?: boolean } = {}
) =>
	write(database, async () => {
		const wasCurrent = (await currentIdIn(database)) === id;
		const protocol = (await database.protocols.get(id))?.data;
		const targets = protocol?.targets ?? [];
		await putProtocol(database, id, null);
		if (options.deleteData)
			await deleteDataOf(
				database,
				targets.map((t) => t.id)
			);
		else if (protocol) await archiveTargets(database, { id, name: protocol.name }, targets);
		const remaining = (await loadSaved(database)).sort(byName);
		const [first] = remaining;
		if (!first) return ensureStarterIn(database);
		if (wasCurrent) await putSettings(database, { currentProtocolId: first.id });
	});

/** P-42: an explicit user edit, unlike the default written on first start. */
export const resetStarter = (database: AppDatabase = db) =>
	write(database, async () => {
		const saved = await getProtocol(STARTER_PROTOCOL_ID, database);
		if (!saved) throw new Error("The starter protocol is no longer saved.");
		const ids = new Set(starterProtocol.targets.map((target) => target.id));
		await archiveTargets(
			database,
			saved,
			saved.targets.filter((target) => !ids.has(target.id))
		);
		await putProtocol(database, STARTER_PROTOCOL_ID, starterProtocol);
	});

/** The targets with new ids, so a copy shares no history with its original (P-5, ADR 0033). */
const withNewTargetIds = (targets: Target[]): Target[] =>
	targets.map((target) => ({ ...target, id: crypto.randomUUID() }));

/**
 * A copy with a new id, new target ids and " (copy)" after the name. The sources and the hidden flags are copied with it
 * (P-5, P-22).
 */
export const duplicateProtocol = (id: string, database: AppDatabase = db) =>
	write(database, async () => {
		const source = await database.protocols.get(id);
		if (!source?.data) throw new Error(`Protocol ${id} not found`);
		const copyId = crypto.randomUUID();
		// The name must stay within the schema's 100 characters
		const base = truncate(source.data.name, DATA_LIMITS.protocolName - COPY_SUFFIX.length);
		await putProtocol(database, copyId, {
			...source.data,
			name: base + COPY_SUFFIX,
			targets: withNewTargetIds(source.data.targets),
		});
		return copyId;
	});

/**
 * The copy's own sources, then the copy itself at the end (P-14). Past 20, the oldest source after the first goes, so the
 * original and the 19 newest stay.
 */
function sourcesOfImport(copy: PublicProtocol): ProtocolData["sources"] {
	const { id, name, author, allowRepublish } = copy;
	const sources = [...copy.sources, { id, name, author, allowRepublish }];
	if (sources.length <= MAX_SOURCES) return sources;
	const [original, ...rest] = sources;
	if (!original) return sources; // not reached: over the limit means at least one
	return [original, ...rest.slice(-(MAX_SOURCES - 1))];
}

/** Saves the library protocol unless it is saved already; `ids` are its targets' new ids. Only inside `write`. */
async function importIn(database: AppDatabase, protocol: PublicProtocol, ids: string[]) {
	const saved = await database.protocols.get(protocol.id);
	if (saved && !saved.deleted) return;
	await putProtocol(database, protocol.id, {
		name: protocol.name,
		description: protocol.description,
		// A published copy has no hidden targets (P-31); the saved protocol starts with none hidden
		targets: protocol.targets.map((target, i) => {
			const id = ids[i];
			if (id === undefined) throw new Error("An imported target has no new id");
			const copy: Target = { ...target, id };
			delete copy.hidden;
			return copy;
		}),
		sources: sourcesOfImport(protocol),
	});
}

/** Derived before the transaction: an await on anything but Dexie inside it would end it early. */
const importedIds = (protocol: PublicProtocol) =>
	Promise.all(protocol.targets.map((t) => importedTargetId(protocol.id, t.id)));

/**
 * Saves a library protocol as the user's own, under the library copy's id, so "saved" means a record with that id
 * exists. Its targets get ids derived from the copy's (`importedTargetId`), so the import shares no history with another
 * protocol, yet every device that imports the same copy gets the same ids (ADR 0033). From then on it's an ordinary
 * protocol: edits change it in place, and saving it again adds nothing and keeps those edits (P-13).
 */
export async function saveLibraryProtocol(protocol: PublicProtocol, database: AppDatabase = db) {
	const generation = database.heldGeneration;
	const ids = await importedIds(protocol);
	return write(database, () => importIn(database, protocol, ids), generation);
}

/** Saves a library protocol as above, if needed, and makes it current (P-12): both or neither, in one transaction. */
export async function activateLibraryProtocol(
	protocol: PublicProtocol,
	database: AppDatabase = db
) {
	const generation = database.heldGeneration;
	const ids = await importedIds(protocol);
	return write(
		database,
		async () => {
			await importIn(database, protocol, ids);
			await putSettings(database, { currentProtocolId: protocol.id });
		},
		generation
	);
}

/** The saved protocols: the current one first, the rest by name. */
export async function listSavedProtocols(database: AppDatabase = db): Promise<SavedProtocol[]> {
	const [saved, currentId] = await Promise.all([loadSaved(database), currentIdIn(database)]);
	const current = saved.find((p) => p.id === currentId);
	return current
		? [current, ...saved.filter((p) => p !== current).sort(byName)]
		: saved.sort(byName);
}

export async function getProtocol(
	id: string,
	database: AppDatabase = db
): Promise<SavedProtocol | undefined> {
	const row = await database.protocols.get(id);
	return !row?.deleted && row?.data ? { id, ...row.data } : undefined;
}

/**
 * The protocol as it is now, but only from the data of this account: ids such as the starter's exist in every account,
 * so after a change of account in another tab the same id would name someone else's protocol (#222).
 */
export const getProtocolOf = (
	accountId: string,
	id: string,
	database: AppDatabase = db
): Promise<SavedProtocol | undefined> =>
	database.transaction("r", database.protocols, database.meta, async () => {
		if ((await getMeta("accountId", database)) !== accountId) throw new OtherAccount();
		return getProtocol(id, database);
	});

/**
 * The protocol the settings name; the starter when that's unset, missing or deleted; and when the starter is gone too
 * (pulled settings can name a protocol this device doesn't have), the first saved protocol by name.
 */
export async function getCurrentProtocol(
	database: AppDatabase = db
): Promise<SavedProtocol | undefined> {
	return (
		(await getProtocol(await currentIdIn(database), database)) ??
		(await getProtocol(STARTER_PROTOCOL_ID, database)) ??
		(await loadSaved(database)).sort(byName)[0]
	);
}

export const useProtocols = () => useLiveQuery(() => listSavedProtocols());
/** `undefined` while loading, `null` when there is no such protocol. */
export const useProtocol = (id: string) =>
	useLiveQuery(async () => (await getProtocol(id)) ?? null, [id]);
/** `undefined` while loading, `null` when the protocol or the target in it is gone. Hidden targets count. */
export const useTarget = (protocolId: string, targetId: string) =>
	useLiveQuery(async () => {
		const protocol = await getProtocol(protocolId);
		return protocol?.targets.find((t) => t.id === targetId) ?? null;
	}, [protocolId, targetId]);
/** `undefined` while loading, `null` when nothing is saved. */
export const useCurrentProtocol = () =>
	useLiveQuery(async () => (await getCurrentProtocol()) ?? null);
