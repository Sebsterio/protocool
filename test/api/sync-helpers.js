// Helpers for the sync tests (M4 step 9, ADR 0020): "devices" (a hybrid logical clock with its own node, a local record
// map and a cursor, like step 10's client) and factories for valid protocol, entry and settings changes.
//
// This file imports no server model, so a test file that only needs the HTTP API (auth-delete.test.js) can use it.
import * as shared from "@app/shared";
import { randomBytes, randomUUID } from "node:crypto";

import { authed } from "./helpers.js";

export const SYNC = "/api/sync";
export const LIBRARY = "/api/library";

/** A random device node id: 16 lowercase hex digits. */
export const randomNode = () => randomBytes(8).toString("hex");

// ------------------------------------------------------------------------------------------------------------------
// Data factories: every result passes shared/src/sync.ts's schemas

/** A protocol target with 2 levels and 2 metrics. */
export const targetData = (id = randomUUID(), overrides = {}) => ({
	id,
	name: "Arms",
	description: "Curls and presses",
	icon: "arms",
	levels: [
		{ id: "l1", label: "Light", intensity: 3, recovery: 1 },
		{ id: "l2", label: "Heavy", intensity: 8, recovery: 3 },
	],
	metrics: [
		{ id: "reps", label: "Reps", type: "number", default: 10 },
		{ id: "warm", label: "Warm-up", type: "checkbox", default: false },
	],
	...overrides,
});

export const protocolData = (overrides = {}) => ({
	name: "Push",
	description: "Upper body",
	targets: [targetData()],
	sources: [],
	...overrides,
});

/** A library copy a protocol was imported from (P-14). */
export const sourceData = (overrides = {}) => ({
	id: randomUUID(),
	name: "Pull",
	author: "Ann",
	allowRepublish: true,
	...overrides,
});

/** The body of POST /api/library (P-31, P-32). */
export const publishBody = (protocol = protocolData(), allowRepublish = true) => ({
	protocol,
	allowRepublish,
});

export const entryId = (date, targetId) => `${date}:${targetId}`;

/** One log (done) or plan: values by metric id. */
export const lineData = (values = { reps: 10 }, done = true) => ({ values, done });

/** An entry's level snapshot (M-21). Tests tell their entries apart by its intensity, 0 to 10. */
export const entryLevel = (intensity, done = false) => ({ intensity, recovery: 2, done });

/** A valid entry: one log, and no level. */
export const entryData = (date, targetId, overrides = {}) => ({
	date,
	targetId,
	details: [lineData()],
	level: null,
	...overrides,
});

/**
 * The largest valid protocol (ADR 0032): 30 targets with 6 levels and 3 metrics each, and 20 sources, every string at
 * its cap and in a 3-byte script. About 167 kB as JSON when all the targets are hidden.
 */
export const largestProtocol = ({ hidden = true } = {}) => {
	const text = (n) => "あ".repeat(n);
	const id = (prefix, i) => `${prefix}${i}`.padEnd(36, "x");
	return {
		name: text(100),
		description: text(2000),
		targets: Array.from({ length: 30 }, () => ({
			id: randomUUID(),
			name: text(50),
			description: text(1000),
			icon: "i".repeat(30),
			...(hidden && { hidden: true }),
			levels: Array.from({ length: 6 }, (_, i) => ({
				id: id("l", i),
				label: text(30),
				intensity: 10,
				recovery: 14,
			})),
			metrics: Array.from({ length: 3 }, (_, i) => ({
				id: id("m", i),
				label: text(30),
				type: "number",
				default: 999,
			})),
		})),
		sources: Array.from({ length: 20 }, () => ({
			id: randomUUID(),
			name: text(100),
			author: text(100),
			allowRepublish: true,
		})),
	};
};

/** The largest valid entry (ADR 0032): 20 lines of 3 values, and 1000 characters of notes in a 3-byte script. */
export const largestEntryData = (date, targetId) => ({
	date,
	targetId,
	details: Array.from({ length: 20 }, () => ({
		values: { ["a".padEnd(36, "x")]: 999, ["b".padEnd(36, "x")]: 999, ["c".padEnd(36, "x")]: true },
		done: true,
	})),
	level: { levelId: "l".padEnd(36, "x"), intensity: 10, recovery: 14, done: true },
	notes: "あ".repeat(1000),
});

/** The `n`th day after 2024-01-01 (UTC), as YYYY-MM-DD. */
export const day = (n) => new Date(Date.UTC(2024, 0, 1 + n)).toISOString().slice(0, 10);

// ------------------------------------------------------------------------------------------------------------------
// Change factories (the stamp is an argument: `device.stamp()`, or `shared.formatHlc(...)` for a hand-made one)

export const protocolChange = (id, hlc, data = protocolData()) => ({
	type: "protocol",
	id,
	hlc,
	deleted: false,
	data,
});

export const entryChange = (date, targetId, hlc, overrides = {}) => ({
	type: "entry",
	id: entryId(date, targetId),
	hlc,
	deleted: false,
	data: entryData(date, targetId, overrides),
});

export const settingsChange = (hlc, currentProtocolId = "standard") => ({
	type: "settings",
	id: "settings",
	hlc,
	deleted: false,
	data: { currentProtocolId },
});

/** A target archived from the starter protocol (ADR 0039). */
export const archivedTargetChange = (targetId, hlc, protocolName = "Standard") => ({
	type: "archivedTarget",
	id: targetId,
	hlc,
	deleted: false,
	data: { target: targetData(targetId), protocolId: "standard", protocolName },
});

export const tombstone = (type, id, hlc) => ({ type, id, hlc, deleted: true });

/** What the server answers for a pushed change: its type, id and the stamp that was sent. */
export const refOf = (change) => ({ type: change.type, id: change.id, hlc: change.hlc });

// ------------------------------------------------------------------------------------------------------------------
// Requests

/** POST /api/sync with a raw body, as the user. Returns the supertest response (any status). */
export const post = (user, body) => authed("post", SYNC, user.token).send(body);

/** `{ type, id }` as one map key. */
const keyOf = (type, id) => `${type}:${id}`;

/**
 * A device of `user`: its own clock (node, and `now` to simulate a skewed system clock), a local copy of the records it
 * has pulled, and a cursor. Like the real client, it merges every stamp it receives into its clock.
 *
 * - `device.stamp()`: a new stamp for a local edit.
 * - `device.push(changes)`: POST /api/sync with the device's cursor, applies the answer (own changes included) and
 *   returns the response body. Throws unless the answer is 200.
 * - `device.pull()`: pushes nothing and pages until `more` is false. Returns the number of pages.
 * - `device.get(type, id)`, `device.live(type)`: the local records (the last change received for each).
 * - `device.received`: every pulled change in the order received.
 */
export function createDevice(user, { node = randomNode(), now = Date.now } = {}) {
	const clock = shared.createClock(node, now);
	const records = new Map();
	const received = [];
	let cursor = 0;

	const device = {
		user,
		node,
		clock,
		records,
		received,
		get cursor() {
			return cursor;
		},
		stamp: () => clock.tick(),
		async push(changes) {
			const res = await post(user, { cursor, changes });
			if (res.status !== 200)
				throw new Error(`sync failed: ${res.status} ${JSON.stringify(res.body)}`);
			for (const change of res.body.changes) {
				clock.receive(change.hlc);
				received.push(change);
				records.set(keyOf(change.type, change.id), change);
			}
			cursor = res.body.cursor;
			return res.body;
		},
		async pull() {
			let pages = 0;
			let more = true;
			while (more) {
				more = (await device.push([])).more;
				pages += 1;
			}
			return pages;
		},
		get: (type, id) => records.get(keyOf(type, id)),
		live: (type) => [...records.values()].filter((c) => c.type === type && !c.deleted),
	};
	return device;
}

/** The sorted ids of a device's live records of one type. */
export const liveIds = (device, type) =>
	device
		.live(type)
		.map((c) => c.id)
		.sort();

/**
 * Pushes changes when the pulled changes don't matter (the cursor is far past any revision, so the pull starts again
 * from 0). Asserts a 200 and returns the response body. Pushes in requests of at most 100 changes, and returns the last response.
 */
export async function pushOnly(user, changes) {
	let body;
	for (let i = 0; i === 0 || i < changes.length; i += shared.SYNC_LIMITS.pushMaxChanges) {
		const res = await post(user, {
			cursor: 1_000_000_000,
			changes: changes.slice(i, i + shared.SYNC_LIMITS.pushMaxChanges),
		});
		if (res.status !== 200) throw new Error(`pushOnly: ${res.status} ${JSON.stringify(res.body)}`);
		body = res.body;
	}
	return body;
}

/** A hand-made stamp. */
export const stampAt = (wall, counter = 0, node = "00000000000000aa") =>
	shared.formatHlc({ wall, counter, node });
