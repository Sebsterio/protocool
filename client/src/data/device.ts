// Whose data the device holds, and which copy of it (#222). All tabs of a browser share one database, and any of them can
// empty it for another account. What a tab still has open then belongs to data that is gone, so every write and clear
// first checks, in its own transaction, that the database still holds the data it is meant for.
//
// The first node id names that copy, its "generation": it is random, and every clear removes it. The node id can change
// later (`setClockBack`); the generation doesn't.
// Signing in with a guest's data keeps it, so what is open stays valid.
import { liveQuery } from "dexie";

import { db } from "./db.ts";
import type { AppDatabase } from "./db.ts";
import { OtherAccount, getMeta, nodeIn, readGeneration } from "./meta.ts";

export interface Device {
	generation: string;
	/** The account whose data it is; undefined for a guest's. */
	owner: string | undefined;
}

/** The device as it is now; names the data on first use. */
export const readDevice = (database: AppDatabase = db): Promise<Device> =>
	database.transaction("rw", database.meta, async () => ({
		generation: (await readGeneration(database)) ?? (await nodeIn(database)),
		owner: await getMeta("accountId", database),
	}));

/**
 * The device, for an action on the data this tab shows: throws `OtherAccount` when the database holds other data by now.
 */
export async function readShownDevice(database: AppDatabase = db): Promise<Device> {
	const shown = database.heldGeneration;
	const device = await readDevice(database);
	if (shown && device.generation !== shown) throw new OtherAccount();
	return device;
}

/** Whether the database still holds this data, for this owner. Inside the transaction that depends on it. */
export const isStill = async (device: Device, database: AppDatabase) =>
	(await readGeneration(database)) === device.generation &&
	(await getMeta("accountId", database)) === device.owner;

/**
 * Sets the generation this tab's UI shows; `write` refuses to write into another one. Only `DeviceBoundary` calls it, so
 * that it always matches what is mounted. Undefined: nothing is on screen yet, and nothing is checked.
 */
export function holdGeneration(generation: string | undefined, database: AppDatabase = db) {
	database.heldGeneration = generation;
}

/** The data that this tab shows now, for a write that may only come once other data is on screen. */
export const shownGeneration = (database: AppDatabase = db) => database.heldGeneration;

/** Whether this tab itself made this generation, by emptying the database. */
export const isMadeHere = (generation: string, database: AppDatabase = db) =>
	database.madeGeneration === generation;

/** The device, without naming its data: null where there is nothing yet. */
export interface SeenDevice {
	generation: string | null;
	owner: string | null;
}

/**
 * Whether the database can't be opened at all: the browser has none (Lockdown Mode), lets this site store nothing, or
 * failed. Browsers name these errors differently, so the name doesn't tell which. Dexie doesn't open it again by itself.
 */
export const isUnopenable = (database: AppDatabase = db): boolean =>
	!globalThis.indexedDB || database.hasFailed();

/** How long `watchDevice` waits before it reads again after a failure. */
export const WATCH_RETRY_MS = 2000;

/**
 * Calls `next` with the device now and after every change, in any tab. When the database can't be read it calls `onError`
 * and tries again until it can; one that couldn't be opened needs a new start of the app. Returns the function that stops it.
 */
export function watchDevice(
	next: (device: SeenDevice) => void,
	onError: (error: unknown) => void,
	database: AppDatabase = db
): () => void {
	// A live query then neither gives a value nor fails
	if (!globalThis.indexedDB) {
		onError(new Error("This browser has no IndexedDB"));
		return () => {};
	}
	let stop = () => {};
	const start = () => {
		// The failure is a value here: a live query says nothing about a database that couldn't be opened, and after any
		// failure it doesn't run again
		const subscription = liveQuery(async () => {
			try {
				return {
					device: {
						generation: (await readGeneration(database)) ?? null,
						owner: (await getMeta("accountId", database)) ?? null,
					},
				};
			} catch (error) {
				return { error };
			}
		}).subscribe((seen) => {
			if (seen.device) {
				next(seen.device);
				return;
			}
			subscription.unsubscribe();
			const retry = setTimeout(start, WATCH_RETRY_MS);
			stop = () => clearTimeout(retry);
			onError(seen.error);
		});
		stop = () => subscription.unsubscribe();
	};
	start();
	return () => stop();
}
