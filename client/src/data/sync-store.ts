// What the sync service (`@/sync/sync-service.ts`) reads and writes on the device: the outbox, the pulled records, the
// clock and the cursor. Nothing here goes through `write()`, so a sync never triggers another one. Only `sync/` may import
// this file (ADR 0034).
import { isNewer, mergeHlc, parseHlc } from "@app/shared";
import type { Change, ChangeRef, Hlc, PulledChange, SyncResponse } from "@app/shared";

import { db, outboxKey } from "./db.ts";
import { isStill } from "./device.ts";
import type { Device } from "./device.ts";
import { isJoining, settleGuestDataIn } from "./guest-data.ts";
import { startOverIn } from "./local-data.ts";
import { getMeta, nodeIn, setMeta } from "./meta.ts";
import type { Position } from "./meta.ts";

// `write.ts` is private to `data/` (ADR 0034), so the sync service sets its callback from here.
export { setAfterWrite } from "./write.ts";

/** The account's data was cleared or replaced while a sync ran: nothing of that run may be sent or written. */
export class AccountChanged extends Error {}

/** The server was restored from a backup: everything is queued again, and the run has to start over (#338). */
export class ServerRestored extends Error {}

/**
 * The outbox as changes, built from the current records: the outbox holds only keys and stamps. An entry whose record
 * is gone is dropped. One transaction, which first checks that the device still holds the data the sync runs for.
 * The entries with the ids in `held` are left out: the user is editing them (M-29).
 */
export const pendingChanges = (
	device: Device,
	held: ReadonlySet<string> = new Set()
): Promise<Change[]> =>
	db.transaction("rw", db.allTables, async () => {
		if (!(await isStill(device, db))) throw new AccountChanged();
		return changesIn(held);
	});

async function changesIn(held: ReadonlySet<string>): Promise<Change[]> {
	const changes: Change[] = [];
	for (const entry of await db.outbox.orderBy("key").toArray()) {
		if (entry.rejected) continue; // refused by the server; tried again at the next start
		if (entry.type === "entry" && held.has(entry.id)) continue;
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
 * stores the cursor. The transaction first checks that the device still holds the data the sync ran for (it may
 * have been cleared or replaced meanwhile, here or in another tab) and writes nothing if not. The same account's data
 * counts as other data once it was cleared: this answer's cursor would skip everything before it.
 *
 * `sentFrom`: the position the request was sent with. When the answer comes from a restored server, nothing of it is
 * applied: everything is queued again, and this throws `ServerRestored`, also when another tab has done so meanwhile.
 *
 * While a guest's data joins (`isJoining`), the first response has to hold everything the account has.
 */
export async function applyResponse(
	device: Device,
	response: SyncResponse,
	pushed: ChangeRef[],
	sentFrom: Position
) {
	const isRestored = await db.transaction("rw", db.allTables, async () => {
		if (!(await isStill(device, db))) throw new AccountChanged();

		const { epoch } = response;
		const known = await getMeta("epoch", db);
		// Another tab has started over since the request. This answer's cursor would skip what has to be pulled again, and its
		// epoch may be the old one.
		if (known !== undefined && sentFrom.epoch !== known) return true;
		if (epoch !== undefined && epoch !== known) {
			if (known !== undefined) {
				await startOverIn(epoch, db);
				return true;
			}
			await setMeta("epoch", epoch, db);
		}

		// The changes that the server has now answered for, by outbox key
		const answered = new Map<string, ChangeRef>();
		for (const ref of pushed) {
			const { type, id, hlc } = ref;
			// Only if the entry still holds the stamp that was pushed. An edit made during the push replaced the entry
			// with a newer stamp, and that change hasn't been sent.
			const key = outboxKey(type, id);
			if ((await db.outbox.get(key))?.hlc !== hlc) continue;
			await db.outbox.delete(key);
			answered.set(key, ref);
		}

		const node = await nodeIn(db);
		let clock = (await getMeta("clock", db)) ?? null;
		// Every pulled stamp goes into the clock, so the next local stamp is newer than all of them.
		for (const { hlc } of response.changes) clock = mergeHlc(clock, hlc, node, Date.now());
		if (clock) await setMeta("clock", clock, db);

		let { changes } = response;
		if (await isJoining(db)) {
			// A record that changed between two pages comes twice, the last time as it is now
			const latest = new Map(changes.map((change) => [outboxKey(change.type, change.id), change]));
			changes = [...latest.values()];
			await settleGuestDataIn(db, changes);
			await setMeta("isJoining", false, db);
			changes = await storeNewRecords(changes);
		}
		for (const change of changes)
			await applyPulledChange(change, answered.delete(outboxKey(change.type, change.id)));
		// Pages go by revision, so what is missing here comes after this cursor. Without a later page there is nothing to
		// wait for: the device has the server's version already
		if (response.more)
			for (const { type, id } of answered.values())
				await db.recordTables[type].update(id, { answeredAfter: response.cursor });

		// Stored as given: it can be lower than the cursor sent (the server reset it), and that is right.
		await setMeta("cursor", response.cursor, db);
		return false;
	});
	// Outside the transaction, which an error would undo
	if (isRestored) throw new ServerRestored();
}

/**
 * Stores the records that the device has no version of, all at once: an account can have thousands, and one by one they
 * would keep the database busy for many seconds. Returns the others. Inside a transaction.
 */
async function storeNewRecords(changes: PulledChange[]): Promise<PulledChange[]> {
	const others: PulledChange[] = [];
	for (const type of ["protocol", "entry", "settings", "archivedTarget"] as const) {
		const table = db.recordTables[type];
		const known = new Set(await table.toCollection().primaryKeys());
		const [ours, news]: [PulledChange[], PulledChange[]] = [[], []];
		for (const change of changes)
			if (change.type === type) (known.has(change.id) ? ours : news).push(change);
		await table.bulkPut(news.map((change) => rowOf(change)));
		others.push(...ours);
	}
	return others;
}

/** The pulled change as the device stores it. */
function rowOf(change: PulledChange) {
	const { id, hlc, deleted } = change;
	// A tombstone keeps no data.
	const row = { id, hlc, deleted, ...(change.deleted ? {} : { data: change.data }) };
	if (change.type !== "entry") return row;
	const separator = id.indexOf(":");
	return { ...row, date: id.slice(0, separator), targetId: id.slice(separator + 1) };
}

/** Whether the server's stamp is this one with an earlier time: it cuts the time of a fast clock (`clampHlc`). */
function isCut(stored: Hlc, sent: Hlc): boolean {
	const [a, b] = [parseHlc(stored), parseHlc(sent)];
	return a.node === b.node && a.counter === b.counter && a.wall < b.wall;
}

/**
 * Last write wins by stamp, except that a pending local change beats an older pulled one. Inside a transaction.
 *
 * `isAnswered`: the server has compared this device's version with its own, and this is the winner. It replaces the local
 * version whatever the stamps say: the server may have stored ours under an earlier stamp, which another device's change
 * can beat although it looks older than ours here (#135).
 */
async function applyPulledChange(change: PulledChange, isAnswered: boolean) {
	const pending = await db.outbox.get(outboxKey(change.type, change.id));
	if (pending && pending.hlc >= change.hlc) return; // ours is newer and will be pushed
	const table = db.recordTables[change.type];
	const local = await table.get(change.id);
	// Another tab may bring a page that was read before the push. Its revisions are earlier, and mostly at or below this
	// one; a later one can bring the older version back until the record itself comes
	const isWinner =
		isAnswered || (local?.answeredAfter !== undefined && change.rev > local.answeredAfter);
	if (local?.hlc === change.hlc) {
		if (isWinner) await table.update(change.id, { answeredAfter: undefined });
		return;
	}
	if (!isWinner && !isNewer(change.hlc, local?.hlc)) return;

	// The pulled change replaces the record, so a pending (older) local change of it is obsolete
	await db.outbox.delete(outboxKey(change.type, change.id));
	await table.put({
		...rowOf(change),
		// Our own version, back under an earlier stamp
		...(isWinner && local && isCut(change.hlc, local.hlc) ? { stampedAs: local.hlc } : {}),
	});
}
