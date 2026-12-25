// POST /api/sync (ADR 0020 and its addendum): push the client's changes in one transaction, then pull everything after
// its cursor. Last write wins per record, by hybrid logical clock stamp.
import {
	type Change,
	type ChangeRef,
	type Hlc,
	type PulledChange,
	SYNC_LIMITS,
	type SyncRequest,
	type SyncResponse,
	clampHlc,
	isNewer,
} from "@app/shared";
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";

import { RECORD_OVERHEAD_BYTES } from "../limits.ts";
import { HttpError } from "../middleware/errors.ts";
import ArchivedTargetRecord from "../models/archived-target-record.ts";
import EntryRecord from "../models/entry-record.ts";
import ProtocolRecord from "../models/protocol-record.ts";
import SettingsRecord from "../models/settings-record.ts";
import SyncCounter from "../models/sync-counter.ts";
import { currentEpoch } from "../models/sync-epoch.ts";
import { lockOwner } from "../owner.ts";

import { type Clamped, forgetPassed, isReplay, rememberClamped } from "./replay.ts";

// The models share one schema shape; this types them as one.
const MODELS: Record<Change["type"], typeof ProtocolRecord> = {
	protocol: ProtocolRecord,
	entry: EntryRecord,
	settings: SettingsRecord,
	archivedTarget: ArchivedTargetRecord,
};

/** Every record type: the pull reads them all. */
const TYPES = [
	"protocol",
	"entry",
	"settings",
	"archivedTarget",
] as const satisfies Change["type"][];

/** The id that a live record's data asks for, if any: an entry's is its natural key, an archived target's its target's. */
function idFromData(change: Change): string | undefined {
	if (change.deleted) return undefined;
	if (change.type === "entry") return `${change.data.date}:${change.data.targetId}`;
	if (change.type === "archivedTarget") return change.data.target.id;
	return undefined;
}

function checkIds(changes: Change[]): void {
	changes.forEach((change, i) => {
		if (change.id !== (idFromData(change) ?? change.id)) {
			throw new HttpError(400, "bad_request", `Invalid fields: changes.${i}.id`, [
				`changes.${i}.id`,
			]);
		}
	});
}

export async function sync(
	userId: string,
	{ cursor, changes }: SyncRequest
): Promise<SyncResponse> {
	checkIds(changes);
	const user = new mongoose.Types.ObjectId(userId);

	// Before the push, whose memory of clamped stamps a new epoch would erase. A restore during this request goes unnoticed
	// here, and the device gets the new epoch at its next sync.
	const epoch = await currentEpoch();
	const { accepted, ignored, revBefore } =
		changes.length > 0
			? await push(user, changes)
			: { accepted: [], ignored: [], revBefore: Infinity };
	// The push raises the counter, which could hide that the cursor was beyond it (#225)
	const page = await pull(user, cursor > revBefore ? 0 : cursor);
	return { accepted, ignored, ...page, epoch };
}

/** A record as it is now, changes from this request included. */
interface Current {
	hlc: Hlc | undefined;
	clamped: Clamped;
	/** What it counts for in the storage limit; 0 when it isn't stored yet. */
	size: number;
}

const keyOf = ({ type, id }: Pick<Change, "type" | "id">) => `${type}:${id}`;

const byteLength = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** What a change's record counts for in the storage limit, without its memory of clamped stamps. */
const sizeOf = (change: Change) =>
	RECORD_OVERHEAD_BYTES + (change.deleted ? 0 : byteLength(change.data));

/** What a record's memory of clamped stamps counts for: with 32 devices it is far bigger than a small record. */
const memorySize = (clamped: Clamped) =>
	Object.keys(clamped).length > 0 ? byteLength(clamped) : 0;

/**
 * The changes with their place in the request, deletions first, so that the room they free is there for the others. Two
 * changes to one record don't depend on this order: their stamps decide.
 */
const deletionsFirst = (changes: Change[]) =>
	[...changes.entries()].sort(([, a], [, b]) => Number(b.deleted) - Number(a.deleted));

/** At most this many paths fit in an error (ErrorBody.fields). The client sends the rest again and hears of the others. */
const MAX_FIELDS = 20;

/** The update that stores the memory of clamped stamps; an empty one is no field at all. */
const storeClamped = (clamped: Clamped) =>
	Object.keys(clamped).length > 0
		? { $set: { clamped }, $unset: {} }
		: { $set: {}, $unset: { clamped: 1 } };

type Write = Parameters<typeof ProtocolRecord.bulkWrite>[0][number];

/** What the database holds for the records of these changes, with one query per type (#423). */
async function readRecords(
	user: mongoose.Types.ObjectId,
	changes: Change[],
	session: ClientSession
): Promise<Map<string, Current>> {
	const records = new Map(
		changes.map((change): [string, Current] => [
			keyOf(change),
			{ hlc: undefined, clamped: {}, size: 0 },
		])
	);
	for (const type of TYPES) {
		const ids = changes.filter((change) => change.type === type).map(({ id }) => id);
		if (ids.length === 0) continue;
		const found = await MODELS[type]
			.find({ userId: user, id: { $in: ids } }, { id: 1, hlc: 1, clamped: 1, size: 1 }, { session })
			.lean<(Partial<Current> & { id: string })[]>();
		for (const { id, hlc, clamped = {}, size = 0 } of found)
			records.set(keyOf({ type, id }), { hlc, clamped, size });
	}
	return records;
}

async function push(user: mongoose.Types.ObjectId, changes: Change[]) {
	const accepted: ChangeRef[] = [];
	const ignored: ChangeRef[] = [];
	/** The counter as this push found it. */
	let revBefore = 0;
	await mongoose.connection.transaction(async (session: ClientSession) => {
		accepted.length = 0;
		ignored.length = 0;
		// The account first: it must still exist, and this write serializes a user's concurrent pushes.
		const { maxSyncBytes } = await lockOwner(user, session);
		const counter = await SyncCounter.findOneAndUpdate(
			{ userId: user },
			{ $inc: { rev: changes.length } },
			{ upsert: true, returnDocument: "after", session, lean: true }
		);
		if (!counter) throw new Error("sync counter upsert returned nothing");
		revBefore = counter.rev - changes.length;
		const firstRev = revBefore + 1;
		const now = Date.now();
		const records = await readRecords(user, changes, session);
		/** Sent at the end, with one command per type and in this order: Atlas counts a free cluster's commands (#423). */
		const writes: Record<Change["type"], Write[]> = {
			protocol: [],
			entry: [],
			settings: [],
			archivedTarget: [],
		};
		// The stamp the client sent for the records already written by this request.
		const written = new Map<string, Hlc>();
		let bytes = counter.bytes ?? 0;
		/** The indexes of the changes that don't fit in the storage limit. */
		const tooMuch: number[] = [];
		/** Counts the record's new size, if it fits. One that doesn't grow always does, so a full account can be emptied. */
		const resize = (record: Current, size: number): boolean => {
			const grows = size - record.size;
			if (grows > 0 && bytes + grows > maxSyncBytes) return false;
			bytes += grows;
			record.size = size;
			return true;
		};

		for (const [i, change] of deletionsFirst(changes)) {
			const ref: ChangeRef = { type: change.type, id: change.id, hlc: change.hlc };
			const filter = { userId: user, id: change.id };
			const key = keyOf(change);
			const record = records.get(key)!;
			const write = (update: mongoose.UpdateQuery<object>, upsert = false) =>
				writes[change.type].push({ updateOne: { filter, update, upsert } });
			const rev = firstRev + i;
			// The device believes that its change won when the stamp it sent is later than the stored one, and it may have
			// pulled the stored record before, and skipped it. A new revision sends it that record again (#135).
			const sendAgain = () => {
				if (record.hlc !== undefined && change.hlc > record.hlc) write({ $set: { rev } });
			};
			if (isReplay(record.clamped, change.hlc)) {
				sendAgain();
				ignored.push(ref);
				continue;
			}

			const stamp = clampHlc(change.hlc, now);
			const wasClamped = stamp !== change.hlc;
			const remembered = wasClamped ? rememberClamped(record.clamped, change.hlc) : record.clamped;

			// A second change to a record in one request: its order is the sent stamps' order. Clamped stamps can tie on
			// the wall time, so the stored stamp never goes backwards.
			const sentEarlier = written.get(key);
			const wins =
				sentEarlier === undefined ? isNewer(stamp, record.hlc) : change.hlc > sentEarlier;
			if (!wins) {
				// The record exists (it was stored, or written earlier in this request).
				if (wasClamped) {
					const size = record.size - memorySize(record.clamped) + memorySize(remembered);
					if (!resize(record, size)) {
						tooMuch.push(i);
						continue;
					}
					record.clamped = remembered;
					write({ $set: { clamped: remembered, size } });
				}
				sendAgain();
				ignored.push(ref);
				continue;
			}

			const hlc = isNewer(stamp, record.hlc) ? stamp : record.hlc!;
			const clamped = forgetPassed(remembered, hlc);
			const size = sizeOf(change) + memorySize(clamped);
			if (!resize(record, size)) {
				// There is nothing to delete for a record the server never had (one it refused earlier, say)
				if (change.deleted && record.hlc === undefined) ignored.push(ref);
				else tooMuch.push(i);
				continue;
			}
			record.hlc = hlc;
			record.clamped = clamped;
			written.set(key, change.hlc);

			const memory = storeClamped(record.clamped);
			write(
				change.deleted
					? {
							$set: { hlc, rev, size, deleted: true, ...memory.$set },
							$unset: { data: 1, ...memory.$unset },
						}
					: {
							$set: { hlc, rev, size, deleted: false, data: change.data, ...memory.$set },
							$unset: memory.$unset,
						},
				true
			);
			accepted.push(ref);
		}
		// Refused by name, like an invalid change: the client keeps those on the device and sends the others again. This
		// undoes the whole request.
		if (tooMuch.length > 0)
			throw new HttpError(
				400,
				"bad_request",
				"Your account's storage is full",
				tooMuch.slice(0, MAX_FIELDS).map((i) => `changes.${i}`)
			);
		for (const type of TYPES)
			if (writes[type].length > 0) await MODELS[type].bulkWrite(writes[type], { session });
		await SyncCounter.updateOne({ userId: user }, { $set: { bytes } }, { session });
	});
	return { accepted, ignored, revBefore };
}

/** Records are read in batches of this many per collection, so a page never holds more than it sends. */
const PULL_BATCH = 25;

async function pull(user: mongoose.Types.ObjectId, cursor: number) {
	const { pullMaxChanges, pullMaxBytes } = SYNC_LIMITS;
	let page: { changes: PulledChange[]; cursor: number; more: boolean } = {
		changes: [],
		cursor,
		more: false,
	};
	await mongoose.connection.transaction(
		async (session: ClientSession) => {
			// A cursor beyond the counter (another account's, or from before a restore) would skip everything up to it:
			// the client starts again from 0.
			const counter = await SyncCounter.findOne(
				{ userId: user },
				{ rev: 1 },
				{ session, lean: true }
			);
			const from = cursor > (counter?.rev ?? 0) ? 0 : cursor;

			// A merge by revision of the collections, each read in batches. One query at a time: a session runs
			// one operation at a time.
			const after: Record<Change["type"], number> = {
				protocol: from,
				entry: from,
				settings: from,
				archivedTarget: from,
			};
			const buffers: Record<Change["type"], PulledChange[]> = {
				protocol: [],
				entry: [],
				settings: [],
				archivedTarget: [],
			};
			const done = new Set<Change["type"]>();
			const refill = async (type: Change["type"]) => {
				const records = await MODELS[type]
					.find(
						{ userId: user, rev: { $gt: after[type] } },
						{ _id: 0, id: 1, hlc: 1, rev: 1, deleted: 1, data: 1 },
						{ session }
					)
					.sort({ rev: 1 })
					.limit(PULL_BATCH)
					.lean();
				buffers[type] = records.map(({ id, hlc, rev, deleted, data }) => {
					const base = { type, id, hlc, deleted, rev };
					// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a discriminated union that TypeScript cannot build from a runtime type
					return (deleted ? base : { ...base, data }) as PulledChange;
				});
				if (records.length < PULL_BATCH) done.add(type);
				if (records.length > 0) after[type] = records[records.length - 1]!.rev;
			};
			for (const type of TYPES) await refill(type);

			const changes: PulledChange[] = [];
			let bytes = 0;
			let more = false;
			for (;;) {
				// An empty buffer is always a finished collection (it's refilled as soon as it empties).
				let next: Change["type"] | undefined;
				for (const type of TYPES) {
					const head = buffers[type][0];
					if (head && (!next || head.rev < buffers[next][0]!.rev)) next = type;
				}
				if (!next) break;
				if (changes.length >= pullMaxChanges || (changes.length > 0 && bytes > pullMaxBytes)) {
					more = true;
					break;
				}
				const change = buffers[next].shift()!;
				changes.push(change);
				bytes += Buffer.byteLength(JSON.stringify(change));
				if (buffers[next].length === 0 && !done.has(next)) await refill(next);
			}
			page = {
				changes,
				cursor: changes.length > 0 ? changes[changes.length - 1]!.rev : from,
				more,
			};
		},
		{ readConcern: { level: "snapshot" } }
	);
	return page;
}
