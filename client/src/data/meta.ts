import { useLiveQuery } from "dexie-react-hooks";

import { db } from "./db.ts";
import type { AppDatabase, MetaKey, MetaValues, OutboxEntry } from "./db.ts";

/** What the user asked for was meant for another account than the one the device or the browser's session holds (#222). */
export class OtherAccount extends Error {
	constructor(options?: ErrorOptions) {
		super("Nothing was done: the account in this browser changed in another tab.", options);
	}
}

export async function getMeta<K extends MetaKey>(
	key: K,
	database: AppDatabase = db
): Promise<MetaValues[K] | undefined> {
	// `meta` stores each key with its own value type (MetaValues); the table type can only say "some value".
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the table type cannot tie a key to its value type
	return (await database.meta.get(key))?.value as MetaValues[K] | undefined;
}

export async function setMeta<K extends MetaKey>(
	key: K,
	value: MetaValues[K],
	database: AppDatabase = db
): Promise<void> {
	await database.meta.put({ key, value });
}

/** 16 random hex digits. Works without HTTPS too, unlike `crypto.randomUUID`. */
export const randomHex = () =>
	Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");

/** The node id, created on first use. Call inside a transaction that includes `meta`. */
export async function nodeIn(database: AppDatabase): Promise<string> {
	const existing = await getMeta("node", database);
	if (existing) return existing;
	const node = randomHex();
	await setMeta("node", node, database);
	return node;
}

/**
 * The data's generation (`device.ts`), or undefined on a device without data. One request, because the app shows nothing
 * until it is read.
 */
export async function readGeneration(database: AppDatabase): Promise<string | undefined> {
	const [generation, node] = await database.meta.bulkGet(["generation", "node"]);
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the table type cannot tie a key to its value type
	return (generation ?? node)?.value as string | undefined;
}

/** The device's node id (16 hex): one per database, created once. The transaction makes two tabs agree on it. */
export const getNode = (database: AppDatabase = db) =>
	database.transaction("rw", database.meta, () => nodeIn(database));

export const getClock = async (database: AppDatabase = db) =>
	(await getMeta("clock", database)) ?? null;
export const getCursor = async (database: AppDatabase = db) =>
	(await getMeta("cursor", database)) ?? 0;
/** What a request goes by: the cursor, and the server's data that it belongs to. Read together. */
export interface Position {
	cursor: number;
	epoch: string | undefined;
}
export const getPosition = (database: AppDatabase = db): Promise<Position> =>
	database.transaction("r", database.meta, async () => ({
		cursor: await getCursor(database),
		epoch: await getMeta("epoch", database),
	}));
export const setCursor = (cursor: number, database: AppDatabase = db) =>
	setMeta("cursor", cursor, database);
export const getMode = (database: AppDatabase = db) => getMeta("mode", database);
export const setMode = (mode: MetaValues["mode"], database: AppDatabase = db) =>
	setMeta("mode", mode, database);
/** Everything unsent, including the changes the server refused (they are not sent, but they are not saved either). */
export const countPending = (database: AppDatabase = db) => database.outbox.count();
/** Those changes, to name the ones a user agreed to lose (`clearLocalData`). */
export type Unsent = OutboxEntry[];
export const listPending = (database: AppDatabase = db): Promise<Unsent> =>
	database.outbox.toArray();
/** Whether a sync has something to send: the refused changes are kept, but not sent. */
export const hasUnsent = async (database: AppDatabase = db): Promise<boolean> =>
	(await database.outbox.filter((entry) => entry.rejected !== 1).first()) !== undefined;
export const countRejected = (database: AppDatabase = db) =>
	database.outbox.where("rejected").equals(1).count();

/** `undefined` while loading, `null` before a mode was chosen. */
export const useMode = () => useLiveQuery(async () => (await getMode()) ?? null);
/** The account whose data the device holds, or null; undefined until it is read. */
export const useOwner = () => useLiveQuery(async () => (await getMeta("accountId")) ?? null);
export const useRejectedCount = () => useLiveQuery(() => countRejected());
export const usePendingCount = () => useLiveQuery(() => countPending());
