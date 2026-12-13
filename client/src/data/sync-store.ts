// What the sync service (`@/sync/sync-service.ts`) reads and writes on the device: the outbox, the pulled records, the
// clock and the cursor. Nothing here goes through `write()`, so a sync never triggers another one. Only `sync/` may import
// this file (ADR 0034).
import { isNewer, mergeHlc } from "@workout-optimizer/shared";
import type { Change, ChangeRef, PulledChange, SyncResponse } from "@workout-optimizer/shared";

import { db, outboxKey } from "./db.ts";
import { getMeta, nodeIn, setMeta } from "./meta.ts";

// `write.ts` is private to `data/` (ADR 0034), so the sync service sets its callback from here.
export { setAfterWrite } from "./write.ts";

/** The account's data was cleared or replaced while a sync ran: nothing of that run may be written. */
export class AccountChanged extends Error {}

/**
 * The outbox as changes, built from the current records: the outbox holds only keys and stamps. An entry whose record
 * is gone (the data was cleared) is dropped.
 */
export async function pendingChanges(): Promise<Change[]> {
	const changes: Change[] = [];
	for (const entry of await db.outbox.orderBy("key").toArray()) {
		if (entry.rejected) continue; // refused by the server; tried again at the next start
		const record = await db.recordTables[entry.type].get(entry.id);
		if (!record) {
			await db.outbox.delete(entry.key);
			continue;
		}
		const { id, hlc, deleted, data } = record;
		// The ids and data were validated when written; the server validates again. The union is too wide for TypeScript.
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a discriminated union that TypeScript cannot build from a runtime type
		changes.push({ type: entry.type, id, hlc, deleted, ...(deleted ? {} : { data }) } as Change);
	}
	return changes;
}

/** Marks refused changes in the outbox (only while the entry still holds the refused stamp). */
export async function markRejected(changes: Change[]) {
	await db.transaction("rw", db.outbox, async () => {
		for (const change of changes) {
			const key = outboxKey(change.type, change.id);
			const entry = await db.outbox.get(key);
			if (entry?.hlc === change.hlc) await db.outbox.put({ ...entry, rejected: true });
		}
	});
}

/** Gives every refused change another try. */
export async function clearRejectedMarks() {
	await db.outbox.toCollection().modify((entry) => {
		if (entry.rejected) delete entry.rejected;
	});
}

/**
 * Applies one response in one transaction: clears the pushed changes from the outbox, applies the pulled changes and
 * stores the cursor. The transaction first checks that the device still holds the data of the account the sync ran for
 * (the data may have been cleared or replaced meanwhile, here or in another tab) and writes nothing if not.
 */
export async function applyResponse(
	accountId: string,
	response: SyncResponse,
	pushed: ChangeRef[]
) {
	await db.transaction("rw", db.allTables, async () => {
		if ((await getMeta("accountId", db)) !== accountId) throw new AccountChanged();

		for (const { type, id, hlc } of pushed) {
			// Only if the entry still holds the stamp that was pushed. An edit made during the push replaced the entry
			// with a newer stamp, and that change hasn't been sent.
			const key = outboxKey(type, id);
			if ((await db.outbox.get(key))?.hlc === hlc) await db.outbox.delete(key);
		}

		const node = await nodeIn(db);
		let clock = (await getMeta("clock", db)) ?? null;
		for (const change of response.changes) {
			// Every pulled stamp goes into the clock, so the next local stamp is newer than all of them.
			clock = mergeHlc(clock, change.hlc, node, Date.now());
			await applyPulledChange(change);
		}
		if (clock) await setMeta("clock", clock, db);

		// Stored as given: it can be lower than the cursor sent (the server reset it), and that is right.
		await setMeta("cursor", response.cursor, db);
	});
}

/** Last write wins by stamp, except that a pending local change beats an older pulled one. Inside a transaction. */
async function applyPulledChange(change: PulledChange) {
	const pending = await db.outbox.get(outboxKey(change.type, change.id));
	if (pending && pending.hlc >= change.hlc) return; // ours is newer and will be pushed
	const table = db.recordTables[change.type];
	if (!isNewer(change.hlc, (await table.get(change.id))?.hlc)) return;

	// The pulled change replaces the record, so a pending (older) local change of it is obsolete
	await db.outbox.delete(outboxKey(change.type, change.id));
	const { id, hlc, deleted } = change;
	// A tombstone keeps no data.
	const row = { id, hlc, deleted, ...(change.deleted ? {} : { data: change.data }) };
	if (change.type === "entry") {
		const separator = id.indexOf(":");
		await table.put({ ...row, date: id.slice(0, separator), targetId: id.slice(separator + 1) });
	} else {
		await table.put(row);
	}
}
