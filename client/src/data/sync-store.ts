// What the sync service (`@/sync/sync-service.ts`) reads and writes on the device: the outbox, the pulled records, the
// clock and the cursor. Nothing here goes through `write()`, so a sync never triggers another one. Only `sync/` may import
// this file (ADR 0034).
import { HLC_MAX_DRIFT_MS, isNewer, mergeHlc, parseHlc } from "@app/shared";
import type { Change, ChangeRef, Hlc, PulledChange, SyncResponse } from "@app/shared";

import { db, outboxKey } from "./db.ts";
import type { AnyRecord, OutboxEntry, RecordType } from "./db.ts";
import { isStill } from "./device.ts";
import type { Device } from "./device.ts";
import { isJoining, settleGuestDataIn } from "./guest-data.ts";
import { startOverIn } from "./local-data.ts";
import { getMeta, nodeIn, randomHex, readGeneration, setMeta } from "./meta.ts";
import type { Position } from "./meta.ts";

// `write.ts` is private to `data/` (ADR 0034), so the sync service sets its callback from here.
export { setAfterWrite } from "./write.ts";

/** The account's data was cleared or replaced while a sync ran: nothing of that run may be sent or written. */
export class AccountChanged extends Error {}

/** The server was restored from a backup: everything is queued again, and the run has to start over (#338). */
export class ServerRestored extends Error {}

/**
 * The outbox as changes, built from the current records: the outbox holds only keys and stamps. An entry whose record
 * is gone is dropped. Read in one transaction, which first checks that the device still holds the data the sync runs for.
 * The entries with the ids in `held` are left out: the user is editing them (M-29).
 */
export async function pendingChanges(
	device: Device,
	held: ReadonlySet<string> = new Set()
): Promise<Change[]> {
	const { changes, gone } = await db.transaction("r", db.allTables, async () => {
		if (!(await isStill(device, db))) throw new AccountChanged();
		return changesIn(held);
	});
	for (const { key, type, id } of gone)
		await db.transaction("rw", db.allTables, async () => {
			if (!(await db.recordTables[type].get(id))) await db.outbox.delete(key);
		});
	return changes;
}

async function changesIn(held: ReadonlySet<string>) {
	const pending = (await db.outbox.orderBy("key").toArray()).filter(
		(entry) =>
			entry.rejected !== 1 && // refused by the server; tried again at the next start
			!(entry.type === "entry" && held.has(entry.id))
	);
	const records = await recordsOf(pending);
	const changes: Change[] = [];
	const gone: OutboxEntry[] = [];
	for (const entry of pending) {
		const record = records.get(entry.key);
		if (!record) {
			gone.push(entry);
			continue;
		}
		const { id, hlc, deleted, data } = record;
		// The ids and data were validated when written; the server validates again. The union is too wide for TypeScript.
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a discriminated union that TypeScript cannot build from a runtime type
		changes.push({ type: entry.type, id, hlc, deleted, ...(deleted ? {} : { data }) } as Change);
	}
	return { changes, gone };
}

const TYPES = ["protocol", "entry", "settings", "archivedTarget"] as const satisfies RecordType[];

/** The device's records with these types and ids, by outbox key. One read per type: one per record takes far longer. */
async function recordsOf(refs: readonly { type: RecordType; id: string }[]) {
	const records = new Map<string, AnyRecord>();
	for (const type of TYPES) {
		const ids = refs.flatMap((ref) => (ref.type === type ? [ref.id] : []));
		if (ids.length === 0) continue;
		for (const record of await db.recordTables[type].bulkGet(ids))
			if (record) records.set(outboxKey(type, record.id), record);
	}
	return records;
}

/** Marks refused changes in the outbox (only while the entry still holds the refused stamp). */
export async function markRejected(changes: Change[]) {
	await db.transaction("rw", db.outbox, async () => {
		for (const change of changes) {
			const key = outboxKey(change.type, change.id);
			const entry = await db.outbox.get(key);
			if (entry?.hlc === change.hlc) await db.outbox.put({ ...entry, rejected: 1 });
		}
	});
}

/** Gives every refused change another try. */
export async function clearRejectedMarks() {
	await db.outbox
		.where("rejected")
		.equals(1)
		.modify((entry) => {
			delete entry.rejected;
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
		const sent = await pendingOf(pushed);
		for (const ref of pushed) {
			// Only if the entry still holds the stamp that was pushed. An edit made during the push replaced the entry
			// with a newer stamp, and that change hasn't been sent.
			const key = outboxKey(ref.type, ref.id);
			if (sent.get(key)?.hlc === ref.hlc) answered.set(key, ref);
		}
		await db.outbox.bulkDelete([...answered.keys()]);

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
		}
		const isAnswered = new Set(answered.keys());
		await applyPulledChanges(changes, isAnswered);
		if (
			changes.some((change) => change.type === "entry" && !change.deleted) &&
			!(await getMeta("welcomeEnded"))
		)
			await setMeta("welcomeEnded", true);
		if (!response.more && !(await getMeta("firstSyncComplete")))
			await setMeta("firstSyncComplete", true);
		for (const { type, id } of changes) answered.delete(outboxKey(type, id));
		// Pages go by revision, so what is missing here comes after this cursor. Without a later page there is nothing to
		// wait for: the device has the server's version already
		if (response.more)
			for (const { type, id } of answered.values())
				await db.recordTables[type].update(id, { answeredAfter: response.cursor });

		// Stored as given: it can be lower than the cursor sent (the server reset it), and that is right.
		await setMeta("cursor", response.cursor, db);
		if (clock && !response.more) await setClockBack(clock);
		return false;
	});
	// Outside the transaction, which an error would undo
	if (isRestored) throw new ServerRestored();
}

/**
 * Sets the clock back when this device's time was ahead once and is right again (#438). Otherwise its edits would carry
 * stamps from the future until then, and win over later ones from other devices (M-26).
 *
 * Only once the server has answered for everything and sent it back: the records then hold the stamps that it stored, which
 * it has cut to its own time, and the clock goes back to the newest of them. The device goes on as a new node, because the
 * server takes a lower stamp of the same node for a retry (`server/sync/replay.ts`).
 *
 * A device whose time is behind has a clock ahead of it too, from the others' stamps. The newest record then has the
 * clock's time, and nothing changes.
 */
async function setClockBack(clock: Hlc) {
	if (parseHlc(clock).wall <= Date.now() + HLC_MAX_DRIFT_MS || (await db.outbox.count())) return;
	let newest: Hlc = "";
	for (const type of TYPES)
		for (const { hlc } of await db.recordTables[type].toArray()) if (hlc > newest) newest = hlc;
	if (!newest || parseHlc(newest).wall >= parseHlc(clock).wall) return;
	await setMeta("generation", (await readGeneration(db))!, db);
	await setMeta("node", randomHex(), db);
	await setMeta("clock", newest, db);
}

/** The unsent changes of these records, by outbox key. */
async function pendingOf(refs: readonly { type: RecordType; id: string }[]) {
	const rows = await db.outbox.bulkGet(refs.map(({ type, id }) => outboxKey(type, id)));
	return new Map(rows.flatMap((row) => (row ? [[row.key, row]] : [])));
}

/** The pulled change as the device stores it. */
function rowOf(change: PulledChange): AnyRecord {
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
 * Last write wins by stamp, except that a pending local change beats an older pulled one. Inside a transaction, with one
 * read and one write per table: one by one, a long history would keep the database busy for a minute.
 *
 * `answered`: the server has compared this device's version of these with its own, and what comes is the winner. It replaces
 * the local version whatever the stamps say: the server may have stored ours under an earlier stamp, which another device's
 * change can beat although it looks older than ours here (#135). The server reads a page from one snapshot, so it holds a
 * record once.
 */
async function applyPulledChanges(changes: PulledChange[], answered: ReadonlySet<string>) {
	const pendings = await pendingOf(changes);
	const records = await recordsOf(changes);
	const changed = new Map<string, { type: RecordType; row: AnyRecord }>();
	const obsolete: string[] = [];
	for (const change of changes) {
		const key = outboxKey(change.type, change.id);
		const pending = pendings.get(key);
		const local = records.get(key);
		if (pending && local && pending.hlc >= change.hlc) continue; // ours is newer and will be pushed
		const row = winnerOf(change, local, answered.has(key));
		if (!row) continue;
		// The pulled change replaces the record, so a pending (older) local change of it is obsolete
		if (pending && row.hlc !== local?.hlc) obsolete.push(key);
		records.set(key, row);
		changed.set(key, { type: change.type, row });
	}
	await db.outbox.bulkDelete(obsolete);
	for (const type of TYPES) {
		const rows = [...changed.values()].flatMap((one) => (one.type === type ? [one.row] : []));
		if (rows.length > 0) await db.recordTables[type].bulkPut(rows);
	}
}

/** The row to store for a pulled change, or undefined when the device's version stays as it is. */
function winnerOf(
	change: PulledChange,
	local: AnyRecord | undefined,
	isAnswered: boolean
): AnyRecord | undefined {
	// Another tab may bring a page that was read before the push. Its revisions are earlier, and mostly at or below this
	// one; a later one can bring the older version back until the record itself comes
	const isWinner =
		isAnswered || (local?.answeredAfter !== undefined && change.rev > local.answeredAfter);
	if (local?.hlc === change.hlc) {
		if (!isWinner || local.answeredAfter === undefined) return undefined;
		const { answeredAfter: _answeredAfter, ...row } = local;
		return row;
	}
	if (!isWinner && !isNewer(change.hlc, local?.hlc)) return undefined;
	return {
		...rowOf(change),
		// Our own version, back under an earlier stamp
		...(isWinner && local && isCut(change.hlc, local.hlc) ? { stampedAs: local.hlc } : {}),
	};
}
