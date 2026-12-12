// Control over the local writes of a component test: hold them, fail them or count them. They act on the real
// (fake-indexeddb) database, so the code under test is the one the app runs. Each ends with its test, also a failed one.
import { db } from "@/data/db.ts";
import Dexie from "dexie";
import { onTestFinished } from "vitest";

/**
 * Plays another tab's write that commits just before the next one here: runs `change` in a transaction and keeps it
 * open, so every later write queues behind it and no live query has seen it. Resolves once `change` has run; call the
 * result to let it commit. Without `change` it only holds the writes back.
 */
export const holdWrites = async (change = async () => {}) => {
	const released = Promise.withResolvers();
	const started = Promise.withResolvers();
	const done = db.transaction("rw", db.allTables, async () => {
		await change();
		started.resolve();
		await Dexie.waitFor(released.promise);
	});
	await Promise.race([started.promise, done]);
	const release = async () => {
		released.resolve();
		await done;
	};
	onTestFinished(release);
	return release;
};

/** Every write fails with "disk full" until the returned function is called. */
export const failWrites = () => {
	const fail = () => {
		throw new Error("disk full");
	};
	db.outbox.hook("creating", fail);
	db.outbox.hook("updating", fail);
	const recover = () => {
		db.outbox.hook("creating").unsubscribe(fail);
		db.outbox.hook("updating").unsubscribe(fail);
	};
	onTestFinished(recover);
	return recover;
};

/** The writes of entry records from here on, new ones and deletions included, one item each. */
export const countEntryWrites = () => {
	const writes = [];
	const created = (id) => void writes.push(id);
	const updated = (_changes, id) => void writes.push(id);
	db.entries.hook("creating", created);
	db.entries.hook("updating", updated);
	onTestFinished(() => {
		db.entries.hook("creating").unsubscribe(created);
		db.entries.hook("updating").unsubscribe(updated);
	});
	return writes;
};

/** The updates of protocol records from here on, one item each. */
export const countProtocolWrites = () => {
	const writes = [];
	const count = (changes) => void writes.push(changes);
	db.protocols.hook("updating", count);
	onTestFinished(() => db.protocols.hook("updating").unsubscribe(count));
	return writes;
};
