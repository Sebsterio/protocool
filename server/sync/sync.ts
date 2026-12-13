// POST /api/sync (ADR 0020 and its addendum): push the client's changes in one transaction, then pull everything after
// its cursor. Last write wins per record, by hybrid logical clock stamp.
import {
	type Change,
	type ChangeRef,
	type PulledChange,
	SYNC_LIMITS,
	type SyncRequest,
	type SyncResponse,
	clampHlc,
	isNewer,
} from "@workout-optimizer/shared";
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";

import { HttpError } from "../middleware/errors.ts";
import EntryRecord from "../models/entry-record.ts";
import ProtocolRecord from "../models/protocol-record.ts";
import SettingsRecord from "../models/settings-record.ts";
import SyncCounter from "../models/sync-counter.ts";

// The three models share one schema shape; this types them as one.
const MODELS: Record<Change["type"], typeof ProtocolRecord> = {
	protocol: ProtocolRecord,
	entry: EntryRecord,
	settings: SettingsRecord,
};

const TYPES = ["protocol", "entry", "settings"] as const satisfies Change["type"][];

/** A new user's first pushes can race on the counter's upsert (E11000): the whole transaction is retried. */
const MAX_ATTEMPTS = 3;

const isDuplicateKey = (err: unknown): boolean =>
	typeof err === "object" && err !== null && "code" in err && err.code === 11000;

/** A live entry's id is its natural key, `<date>:<targetId>`. */
function checkEntryIds(changes: Change[]): void {
	changes.forEach((change, i) => {
		if (
			change.type === "entry" &&
			!change.deleted &&
			change.id !== `${change.data.date}:${change.data.targetId}`
		) {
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
	checkEntryIds(changes);
	const user = new mongoose.Types.ObjectId(userId);

	let accepted: ChangeRef[] = [];
	let ignored: ChangeRef[] = [];
	if (changes.length > 0) {
		for (let attempt = 1; ; attempt++) {
			try {
				({ accepted, ignored } = await push(user, changes));
				break;
			} catch (err) {
				if (!isDuplicateKey(err) || attempt >= MAX_ATTEMPTS) throw err;
			}
		}
	}

	const page = await pull(user, cursor);
	return { accepted, ignored, ...page };
}

/**
 * A clamped stamp is clamped again on a retry, to a later time, and could then win over a newer edit. So a record
 * remembers, per device (the stamp's node), the highest clamped stamp it was sent, accepted or not. A device's stamps
 * only increase, so a change from that device at or below it is a retry, or older than the device's own later edit:
 * either way it's ignored. The memory holds one stamp per device that ever ran fast.
 */
const nodeOf = (hlc: string) => hlc.slice(-16);
const rememberClamped = (hlc: string) => ({ $max: { [`clamped.${nodeOf(hlc)}`]: hlc } });

interface Stored {
	hlc?: string;
	clamped?: Record<string, string>;
}

async function push(user: mongoose.Types.ObjectId, changes: Change[]) {
	const accepted: ChangeRef[] = [];
	const ignored: ChangeRef[] = [];
	await mongoose.connection.transaction(async (session: ClientSession) => {
		accepted.length = 0;
		ignored.length = 0;
		// The counter first: this write serializes a user's concurrent pushes.
		const counter = await SyncCounter.findOneAndUpdate(
			{ userId: user },
			{ $inc: { rev: changes.length } },
			{ upsert: true, returnDocument: "after", session, lean: true }
		);
		if (!counter) throw new Error("sync counter upsert returned nothing");
		const firstRev = counter.rev - changes.length + 1;
		const now = Date.now();
		// Each record as it was before this request.
		const before = new Map<string, Stored | null>();
		// Records already written by this request: the stamp the client sent and the one stored.
		const written = new Map<string, { sent: string; stored: string }>();

		for (const [i, change] of changes.entries()) {
			const ref: ChangeRef = { type: change.type, id: change.id, hlc: change.hlc };
			const Record = MODELS[change.type];
			const filter = { userId: user, id: change.id };
			const key = `${change.type}:${change.id}`;
			const clamped = clampHlc(change.hlc, now);
			const remember = clamped !== change.hlc ? rememberClamped(change.hlc) : undefined;

			if (!before.has(key)) {
				before.set(
					key,
					await Record.findOne(filter, { hlc: 1, clamped: 1 }, { session }).lean<Stored | null>()
				);
			}
			const stored = before.get(key);
			const highest = stored?.clamped?.[nodeOf(change.hlc)];
			if (highest !== undefined && change.hlc <= highest) {
				ignored.push(ref);
				continue;
			}

			const earlier = written.get(key);
			let hlc: string;
			if (earlier) {
				// A second change to a record in one request: its order is the sent stamps' order. Clamped stamps can
				// tie on the wall time, so the stored stamp never goes backwards.
				hlc = clamped > earlier.stored ? clamped : earlier.stored;
				if (change.hlc <= earlier.sent) hlc = "";
			} else {
				hlc = isNewer(clamped, stored?.hlc) ? clamped : "";
			}
			if (!hlc) {
				// The record exists (it was stored, or written earlier in this request).
				if (remember) await Record.updateOne(filter, remember, { session });
				ignored.push(ref);
				continue;
			}

			const rev = firstRev + i;
			const set = change.deleted
				? { hlc, rev, deleted: true }
				: { hlc, rev, deleted: false, data: change.data };
			await Record.updateOne(
				filter,
				{ $set: set, ...(change.deleted ? { $unset: { data: 1 } } : {}), ...remember },
				{ upsert: true, session }
			);
			written.set(key, { sent: change.hlc, stored: hlc });
			accepted.push(ref);
		}
	});
	return { accepted, ignored };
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

			// A merge by revision of the three collections, each read in batches. One query at a time: a session runs
			// one operation at a time.
			const after: Record<Change["type"], number> = { protocol: from, entry: from, settings: from };
			const buffers: Record<Change["type"], PulledChange[]> = {
				protocol: [],
				entry: [],
				settings: [],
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
