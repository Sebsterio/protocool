// #134: the storage count of an account stays right, whatever is pushed: random requests, some at the same time, against
// a limit small enough to be reached.
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";

import { RECORD_OVERHEAD_BYTES } from "../../server/limits.ts";

import { mongoose, registerUser, useDatabase } from "./helpers.js";
import { day, entryChange, post, stampAt, tombstone } from "./sync-helpers.js";

const LIMIT = 6_000;
vi.mock(import("../../server/limits.ts"), async (original) => {
	const limits = await original();
	return { ...limits, limitsOf: () => ({ ...limits.TIERS.standard, maxSyncBytes: 6_000 }) };
});

useDatabase();

/** A small seeded generator (mulberry32), so a failure can be repeated. */
const randomFrom = (seed) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

it.each([1, 2, 3])(
	"#134: the count is the sum of the records' sizes, and within the limit (seed %i)",
	async (seed) => {
		const random = randomFrom(seed);
		const below = (n) => Math.floor(random() * n);
		const user = await registerUser();
		const target = randomUUID();
		const start = Date.now() - 1_000_000;
		const sent = [];
		const statuses = new Set();

		const change = (round) => {
			// Now and then the same change again, as after a lost answer
			if (sent.length > 0 && below(6) === 0) return sent[below(sent.length)];
			const isAhead = below(4) === 0;
			const wall = isAhead
				? Date.now() + 3_600_000 + below(1000)
				: start + round * 1000 + below(1000);
			const hlc = stampAt(wall, below(3), `00000000000000b${below(4)}`);
			const date = day(below(12));
			const next =
				below(4) === 0
					? tombstone("entry", `${date}:${target}`, hlc)
					: entryChange(date, target, hlc, { notes: "é".repeat(1 + below(400)) });
			sent.push(next);
			return next;
		};

		for (let round = 0; round < 15; round++) {
			const requests = Array.from({ length: 1 + below(3) }, () =>
				Array.from({ length: 1 + below(6) }, () => change(round))
			);
			const answers = await Promise.all(
				requests.map((changes) => post(user, { cursor: 0, changes }))
			);
			answers.forEach((res) => statuses.add(res.status));

			const records = await mongoose.connection.db.collection("entries").find({}).toArray();
			const counter = await mongoose.connection.db.collection("syncCounters").findOne({});
			for (const { size, data, clamped } of records)
				expect(size).toBe(
					[data, clamped].reduce(
						(sum, part) => sum + (part ? Buffer.byteLength(JSON.stringify(part)) : 0),
						RECORD_OVERHEAD_BYTES
					)
				);
			const total = records.reduce((sum, { size }) => sum + size, 0);
			expect(counter?.bytes ?? 0).toBe(total);
			expect(total).toBeLessThanOrEqual(LIMIT);
		}
		// The limit was reached, and nothing else went wrong
		expect([...statuses].sort()).toEqual([200, 400]);
	}
);
