// POST /api/sync (M4 step 9, ADR 0020 and its addendum of 2026-12-04, #95): the sync endpoint and the data model behind
// it. Spike A's seven scenarios, then access, validation, push and pull, paging, limits, per-user scoping, the model's
// constraints and transactions. A "device" is a clock with its own node plus a local copy of the records
// (sync-helpers.js).
import * as shared from "@app/shared";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import ArchivedTargetRecord from "../../server/models/archived-target-record.ts";
import EntryRecord from "../../server/models/entry-record.ts";
import ProtocolRecord from "../../server/models/protocol-record.ts";
import PublicProtocol from "../../server/models/public-protocol.ts";
import SettingsRecord from "../../server/models/settings-record.ts";
import SyncCounter from "../../server/models/sync-counter.ts";

import { api, authGuardTests, authed, mongoose, registerUser, useDatabase } from "./helpers.js";
import {
	SYNC,
	archivedTargetChange,
	createDevice,
	day,
	entryChange,
	entryId,
	entryLevel,
	largestEntryData,
	largestProtocol,
	lineData,
	liveIds,
	post,
	protocolChange,
	protocolData,
	pushOnly,
	refOf,
	settingsChange,
	stampAt,
	targetData,
	tombstone,
} from "./sync-helpers.js";

useDatabase();

const { SYNC_LIMITS } = shared;
const raw = (name) => mongoose.connection.db.collection(name);
/** A fixed point in time for the devices' clocks, close enough to server time that the clamp never touches a stamp. */
const BASE = Date.now();
/** A device clock that always reads `BASE + ms`. */
const at = (ms) => () => BASE + ms;
/** The records a device holds, as comparable plain objects (no rev), sorted. */
const view = (device) =>
	[...device.records.values()]
		.map(({ type, id, hlc, deleted, data }) => ({ type, id, hlc, deleted, ...(data && { data }) }))
		.sort((x, y) => `${x.type}:${x.id}`.localeCompare(`${y.type}:${y.id}`));
const TARGET = "standard-arms";
const EPOCH = expect.stringMatching(/^[0-9a-f-]{36}$/);

// ------------------------------------------------------------------------------------------------------------------
// Spike A's scenarios (ADR 0020)

describe("spike A scenarios", () => {
	it("1. offline edits on A reach B, and B's earlier entries survive on A", async () => {
		const user = await registerUser();
		const a = createDevice(user, { now: at(1000) });
		const b = createDevice(user, { now: at(0) });
		const f = randomUUID();

		const earlier = entryChange(day(0), f, b.stamp(), { level: entryLevel(2) });
		await b.push([earlier]);

		// A was offline: it never saw B's entry. Its edits cover all three record types.
		const p = randomUUID();
		const edits = [
			entryChange(day(1), f, a.stamp()),
			entryChange(day(2), f, a.stamp()),
			protocolChange(p, a.stamp()),
			settingsChange(a.stamp(), p),
		];
		const res = await a.push(edits);
		expect(res.accepted).toEqual(edits.map(refOf));
		expect(res.ignored).toEqual([]);

		await b.pull();
		const expectedLogs = [day(0), day(1), day(2)].map((d) => entryId(d, f));
		for (const device of [a, b]) {
			expect(liveIds(device, "entry")).toEqual(expectedLogs);
			expect(liveIds(device, "protocol")).toEqual([p]);
			expect(device.get("settings", "settings").data).toEqual({ currentProtocolId: p });
		}
		expect(a.get("entry", entryId(day(0), f)).data.level.intensity).toBe(2);
		expect(view(a)).toEqual(view(b));
	});

	it("2. edits to different targets on the same day are both kept", async () => {
		const user = await registerUser();
		const a = createDevice(user, { now: at(0) });
		const b = createDevice(user, { now: at(10) });
		const f1 = randomUUID();
		const f2 = randomUUID();
		await a.push([entryChange(day(0), f1, a.stamp(), { level: entryLevel(1) })]);
		await b.push([entryChange(day(0), f2, b.stamp(), { level: entryLevel(7) })]);
		await a.pull();
		for (const device of [a, b]) {
			expect(liveIds(device, "entry")).toEqual([entryId(day(0), f1), entryId(day(0), f2)].sort());
			expect(device.get("entry", entryId(day(0), f1)).data.level.intensity).toBe(1);
			expect(device.get("entry", entryId(day(0), f2)).data.level.intensity).toBe(7);
		}
	});

	describe("3. two edits to the same entry converge on the later stamp, in either sync order", () => {
		it.each([
			["the earlier edit syncs first", true],
			["the later edit syncs first", false],
		])("%s", async (_name, earlierFirst) => {
			const user = await registerUser();
			const a = createDevice(user, { now: at(0) });
			const b = createDevice(user, { now: at(5000) });
			const earlier = entryChange(day(0), TARGET, a.stamp(), { level: entryLevel(3) });
			const later = entryChange(day(0), TARGET, b.stamp(), { level: entryLevel(9) });

			const first = earlierFirst ? await a.push([earlier]) : await b.push([later]);
			expect(first.accepted).toEqual([refOf(earlierFirst ? earlier : later)]);
			const second = earlierFirst ? await b.push([later]) : await a.push([earlier]);
			if (earlierFirst) {
				expect(second.accepted).toEqual([refOf(later)]);
				expect(second.ignored).toEqual([]);
			} else {
				expect(second.accepted).toEqual([]);
				expect(second.ignored).toEqual([refOf(earlier)]);
			}

			await a.pull();
			await b.pull();
			for (const device of [a, b]) {
				const record = device.get("entry", entryId(day(0), TARGET));
				expect(record.data.level.intensity).toBe(9);
				expect(record.hlc).toBe(later.hlc);
			}
			expect(view(a)).toEqual(view(b));
		});
	});

	describe("3b. two devices editing one protocol keep only the later protocol (whole-protocol last write wins)", () => {
		it.each([
			["the earlier edit syncs first", true],
			["the later edit syncs first", false],
		])("%s", async (_name, earlierFirst) => {
			const user = await registerUser();
			const a = createDevice(user, { now: at(0) });
			const b = createDevice(user, { now: at(5000) });
			const p = randomUUID();
			const targetA = randomUUID();
			const targetB = randomUUID();
			const earlier = protocolChange(
				p,
				a.stamp(),
				protocolData({ name: "From A", targets: [targetData(targetA, { name: "A's target" })] })
			);
			const later = protocolChange(
				p,
				b.stamp(),
				protocolData({ name: "From B", targets: [targetData(targetB, { name: "B's target" })] })
			);

			if (earlierFirst) {
				await a.push([earlier]);
				await b.push([later]);
			} else {
				await b.push([later]);
				await a.push([earlier]);
			}
			await a.pull();
			await b.pull();
			for (const device of [a, b]) {
				const protocol = device.get("protocol", p);
				expect(protocol.hlc).toBe(later.hlc);
				expect(protocol.data.name).toBe("From B");
				// Not merged: A's target is gone.
				expect(protocol.data.targets.map((f) => f.id)).toEqual([targetB]);
			}
		});
	});

	describe("4. delete against edit: the later one wins, in both directions and both arrival orders", () => {
		it.each([
			["a later delete beats an earlier edit, the edit arriving first", true, false],
			["a later delete beats an earlier edit, the delete arriving first", true, true],
			["a later edit beats an earlier delete, the delete arriving first", false, false],
			["a later edit beats an earlier delete, the edit arriving first", false, true],
		])("%s", async (_name, laterIsDelete, laterArrivesFirst) => {
			const user = await registerUser();
			const a = createDevice(user, { now: at(0) });
			const b = createDevice(user, { now: at(5000) });
			const id = entryId(day(0), TARGET);
			const earlier = laterIsDelete
				? entryChange(day(0), TARGET, a.stamp(), { level: entryLevel(4) })
				: tombstone("entry", id, a.stamp());
			const later = laterIsDelete
				? tombstone("entry", id, b.stamp())
				: entryChange(day(0), TARGET, b.stamp(), { level: entryLevel(6) });

			const [first, second] = laterArrivesFirst
				? [
						[b, later],
						[a, earlier],
					]
				: [
						[a, earlier],
						[b, later],
					];
			await first[0].push([first[1]]);
			const res = await second[0].push([second[1]]);
			// Whichever arrives second: accepted when it is the later one, ignored when it is the earlier one.
			if (laterArrivesFirst) expect(res.ignored).toEqual([refOf(earlier)]);
			else expect(res.accepted).toEqual([refOf(later)]);

			await a.pull();
			await b.pull();
			for (const device of [a, b]) {
				const record = device.get("entry", id);
				expect(record.hlc).toBe(later.hlc);
				expect(record.deleted).toBe(laterIsDelete);
				if (laterIsDelete) expect(record).not.toHaveProperty("data");
				else expect(record.data.level.intensity).toBe(6);
			}
		});
	});

	it("5. a retried push creates no duplicate and no new record revision", async () => {
		const user = await registerUser();
		const device = createDevice(user);
		const p = randomUUID();
		const changes = [
			entryChange(day(0), TARGET, device.stamp()),
			protocolChange(p, device.stamp()),
		];

		// The first response is "lost": the device keeps its cursor and sends the same changes again.
		const first = await post(user, { cursor: 0, changes });
		expect(first.status).toBe(200);
		expect(first.body.accepted).toEqual(changes.map(refOf));
		const revsBefore = {
			entries: (await raw("entries").findOne({})).rev,
			protocols: (await raw("protocols").findOne({})).rev,
		};

		const retry = await post(user, { cursor: 0, changes });
		expect(retry.status).toBe(200);
		expect(retry.body.accepted).toEqual([]);
		expect(retry.body.ignored).toEqual(changes.map(refOf));
		// The pull half still returns each record once, with the revision it already had.
		expect(retry.body.changes).toEqual(first.body.changes);

		expect(await raw("entries").countDocuments()).toBe(1);
		expect(await raw("protocols").countDocuments()).toBe(1);
		const revsAfter = {
			entries: (await raw("entries").findOne({})).rev,
			protocols: (await raw("protocols").findOne({})).rev,
		};
		expect(revsAfter).toEqual(revsBefore);

		await device.pull();
		expect(device.received).toHaveLength(2);
	});

	describe("6. clock skew", () => {
		it("a stamp 1 hour ahead is clamped to server time plus 60 s, so an honest edit after the clamp window wins", async () => {
			const user = await registerUser();
			const realNow = Date.now;
			const skewed = createDevice(user, { now: () => Date.now() + 3_600_000 });
			const honest = createDevice(user, { now: () => Date.now() });
			const id = entryId(day(0), TARGET);

			const sent = entryChange(day(0), TARGET, skewed.stamp(), { level: entryLevel(10) });
			const before = Date.now();
			const res = await skewed.push([sent]);
			const after = Date.now();
			// Named by the stamp the client sent, so it can clear its outbox...
			expect(res.accepted).toEqual([refOf(sent)]);
			// ...but stored, and pulled, with the clamped stamp: counter and node kept.
			const stored = res.changes.find((c) => c.id === id);
			const sentParts = shared.parseHlc(sent.hlc);
			const storedParts = shared.parseHlc(stored.hlc);
			expect(sentParts.wall).toBeGreaterThan(after + 3_000_000);
			expect(storedParts.wall).toBeGreaterThanOrEqual(before + 60_000);
			expect(storedParts.wall).toBeLessThanOrEqual(after + 60_000);
			expect(storedParts.counter).toBe(sentParts.counter);
			expect(storedParts.node).toBe(sentParts.node);

			// Inside the clamp window an honest edit is older than the clamped stamp and loses...
			const early = entryChange(day(0), TARGET, honest.stamp(), { level: entryLevel(1) });
			expect((await honest.push([early])).ignored).toEqual([refOf(early)]);

			// ...but once the server's clock is past the window (its Date.now moved on by 2 minutes), it wins.
			const spy = vi.spyOn(Date, "now").mockImplementation(() => realNow() + 120_000);
			try {
				const stamp = shared.formatHlc({
					wall: realNow() + 120_000,
					counter: 0,
					node: honest.node,
				});
				const late = entryChange(day(0), TARGET, stamp, { level: entryLevel(2) });
				const lateRes = await honest.push([late]);
				expect(lateRes.accepted).toEqual([refOf(late)]);
				expect(lateRes.ignored).toEqual([]);
			} finally {
				spy.mockRestore();
			}
			await skewed.pull();
			for (const device of [honest, skewed]) {
				expect(device.get("entry", id).data.level.intensity).toBe(2);
			}
		});

		it("a device 10 minutes behind that received newer stamps still wins with its next edit", async () => {
			const user = await registerUser();
			const a = createDevice(user, { now: () => Date.now() });
			const behind = createDevice(user, { now: () => Date.now() - 600_000 });
			const stale = createDevice(user, { now: () => Date.now() - 600_000 });
			const id = entryId(day(0), TARGET);

			const fromA = entryChange(day(0), TARGET, a.stamp(), { level: entryLevel(5) });
			await a.push([fromA]);

			// A device that never heard of A's edit stamps 10 minutes in the past, so its edit loses.
			const lost = entryChange(day(0), TARGET, stale.stamp(), { level: entryLevel(1) });
			expect((await stale.push([lost])).ignored).toEqual([refOf(lost)]);

			// A device with the same skew that pulled first merges A's stamp into its clock, and its next edit is newer.
			await behind.pull();
			const edit = entryChange(day(0), TARGET, behind.stamp(), { level: entryLevel(8) });
			expect(edit.hlc > fromA.hlc).toBe(true);
			expect(shared.parseHlc(edit.hlc).wall).toBe(shared.parseHlc(fromA.hlc).wall);
			const res = await behind.push([edit]);
			expect(res.accepted).toEqual([refOf(edit)]);

			await a.pull();
			expect(a.get("entry", id).data.level.intensity).toBe(8);
			expect(a.get("entry", id).hlc).toBe(edit.hlc);
		});
	});

	describe("7. two devices pushing concurrently while a third pulls: the third ends up with all 40", () => {
		/** The third device pulled everything exactly once: 40 records, each once, in increasing revision order. */
		const expectAll40 = (device) => {
			expect(device.records.size).toBe(40);
			expect(device.live("entry")).toHaveLength(20);
			expect(device.live("protocol")).toHaveLength(20);
			expect(device.received).toHaveLength(40);
			const revs = device.received.map((c) => c.rev);
			for (let i = 1; i < revs.length; i++) expect(revs[i]).toBeGreaterThan(revs[i - 1]);
		};

		it("in several small requests each, with the third device pulling all the while", async () => {
			const user = await registerUser();
			const a = createDevice(user, { now: at(0) });
			const b = createDevice(user, { now: at(0) });
			const c = createDevice(user, { now: at(0) });
			const entries = Array.from({ length: 20 }, (_, i) => entryChange(day(i), TARGET, a.stamp()));
			const protocols = Array.from({ length: 20 }, () => protocolChange(randomUUID(), b.stamp()));
			const pushBatches = async (device, changes) => {
				for (let i = 0; i < changes.length; i += 5) await device.push(changes.slice(i, i + 5));
			};
			const pulling = async () => {
				for (let i = 0; i < 6; i++) await c.pull();
			};

			await Promise.all([pushBatches(a, entries), pushBatches(b, protocols), pulling()]);
			await c.pull();
			expectAll40(c);
			// A and B converge too.
			await a.pull();
			await b.pull();
			expect(view(a)).toEqual(view(c));
			expect(view(b)).toEqual(view(c));
		});

		it("in one request of 20 each, sent at the same time", async () => {
			const user = await registerUser();
			const a = createDevice(user, { now: at(0) });
			const b = createDevice(user, { now: at(0) });
			const c = createDevice(user, { now: at(0) });
			const entries = Array.from({ length: 20 }, (_, i) => entryChange(day(i), TARGET, a.stamp()));
			const protocols = Array.from({ length: 20 }, () => protocolChange(randomUUID(), b.stamp()));
			const [ra, rb] = await Promise.all([a.push(entries), b.push(protocols)]);
			expect(ra.accepted).toHaveLength(20);
			expect(rb.accepted).toHaveLength(20);
			await c.pull();
			expectAll40(c);
		});

		it("two first pushes of a new user race for the revision counter, and both succeed", async () => {
			for (let round = 0; round < 5; round++) {
				const user = await registerUser();
				const a = createDevice(user);
				const b = createDevice(user);
				const [ra, rb] = await Promise.all([
					a.push([entryChange(day(0), TARGET, a.stamp())]),
					b.push([entryChange(day(1), TARGET, b.stamp())]),
				]);
				expect(ra.accepted).toHaveLength(1);
				expect(rb.accepted).toHaveLength(1);
				await a.pull();
				expect(a.live("entry")).toHaveLength(2);
				// One counter for the user, and two distinct revisions (review of #127).
				const counters = await raw("syncCounters")
					.find({ userId: new mongoose.Types.ObjectId(user.id) })
					.toArray();
				expect(counters.map((c) => c.rev)).toEqual([2]);
				expect([...new Set(a.received.map((c) => c.rev))].sort()).toEqual([1, 2]);
			}
		});
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Access

describe("POST /api/sync: access", () => {
	authGuardTests("post", SYNC);

	it("403 without an Origin, or from another origin, before the session is looked at; nothing is stored", async () => {
		const user = await registerUser();
		const body = { cursor: 0, changes: [entryChange(day(0), TARGET, stampAt(BASE))] };
		const none = await authed("post", SYNC, user.token).unset("Origin").send(body);
		const evil = await authed("post", SYNC, user.token)
			.set("Origin", "https://evil.example")
			.send(body);
		const anonymous = await api().post(SYNC).set("Origin", "https://evil.example").send(body);
		for (const res of [none, evil, anonymous]) {
			expect(res.status).toBe(403);
			expect(res.body).toEqual({
				error: { code: "forbidden", message: "Cross-origin request refused" },
			});
		}
		expect(await raw("entries").countDocuments()).toBe(0);
	});

	it("takes only POST", async () => {
		const user = await registerUser();
		const res = await authed("get", SYNC, user.token);
		expect(res.status).toBe(404);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Validation

describe("POST /api/sync: validation", () => {
	const stamp = () => stampAt(BASE, 1, "0123456789abcdef");
	const send = async (body) => {
		const user = await registerUser();
		return post(user, body);
	};
	const expectBadRequest = (res) => {
		expect(res.status).toBe(400);
		expect(res.body.error.code).toBe("bad_request");
		expect(res.body.error.fields.length).toBeGreaterThan(0);
		return res.body.error.fields;
	};

	it("needs a cursor and changes", async () => {
		expect(expectBadRequest(await send({ changes: [] }))).toEqual(["cursor"]);
		expect(expectBadRequest(await send({ cursor: 0 }))).toEqual(["changes"]);
		expect(expectBadRequest(await send({}))).toEqual(["changes", "cursor"]);
	});

	it.each([
		["negative", -1],
		["fractional", 1.5],
		["a string", "0"],
		["null", null],
	])("rejects a cursor that is %s", async (_name, cursor) => {
		expect(expectBadRequest(await send({ cursor, changes: [] }))).toEqual(["cursor"]);
	});

	it("rejects an unknown top-level key", async () => {
		expect(expectBadRequest(await send({ cursor: 0, changes: [], userId: "x" }))).toEqual(["body"]);
	});

	it("rejects more than 100 changes per request, and stores nothing; 100 is fine", async () => {
		const user = await registerUser();
		const changes = Array.from({ length: SYNC_LIMITS.pushMaxChanges + 1 }, (_, i) =>
			entryChange(day(i), TARGET, stamp())
		);
		const res = await post(user, { cursor: 0, changes });
		expect(expectBadRequest(res)).toEqual(["changes"]);
		expect(await raw("entries").countDocuments()).toBe(0);
		expect((await post(user, { cursor: 0, changes: changes.slice(0, 100) })).status).toBe(200);
	});

	describe("rejects, naming a path inside the change", () => {
		const f = randomUUID();
		const protocol = () =>
			protocolChange(randomUUID(), stamp(), protocolData({ targets: [targetData(f)] }));
		const entry = () => entryChange(day(0), TARGET, stamp());
		const settings = () => settingsChange(stamp());
		// [name, builds a valid change, breaks it]
		it.each([
			["an unknown key on a change", entry, (c) => (c.userId = "someone-else")],
			["an unknown key on an entry", entry, (c) => (c.data.extra = 1)],
			["an unknown key on a protocol", protocol, (c) => (c.data.extra = 1)],
			["an unknown key on a protocol target", protocol, (c) => (c.data.targets[0].extra = 1)],
			["an unknown key on a level", protocol, (c) => (c.data.targets[0].levels[0].extra = 1)],
			["an unknown key on a metric", protocol, (c) => (c.data.targets[0].metrics[0].extra = 1)],
			["an unknown key on settings", settings, (c) => (c.data.extra = 1)],
			[
				"a tombstone with data",
				() => tombstone("protocol", randomUUID(), stamp()),
				(c) => (c.data = protocolData()),
			],
			["a live change without data", entry, (c) => delete c.data],
			["deleted as a string", entry, (c) => (c.deleted = "false")],
			["a stamp with an upper-case node", entry, (c) => (c.hlc = c.hlc.toUpperCase())],
			["a short stamp", entry, (c) => (c.hlc = "123:1:ab")],
			["no stamp", entry, (c) => delete c.hlc],
			["an unknown type", entry, (c) => (c.type = "weight")],
			["a protocol id that is not a UUID", protocol, (c) => (c.id = "my-protocol")],
			["a settings id other than settings", settings, (c) => (c.id = "prefs")],
			["a malformed entry id", entry, (c) => (c.id = "2024-1-1:standard-arms")],
			["an empty protocol name", protocol, (c) => (c.data.name = "  ")],
			["a protocol name over 100 characters", protocol, (c) => (c.data.name = "x".repeat(101))],
			[
				"more than 40 targets",
				protocol,
				(c) => (c.data.targets = Array.from({ length: 41 }, () => targetData())),
			],
			["an intensity of 11", entry, (c) => (c.data.level = entryLevel(11))],
			["a recovery of 15", entry, (c) => (c.data.level = { ...entryLevel(1), recovery: 15 })],
			[
				"a metric value that is a string",
				entry,
				(c) => (c.data.details = [lineData({ reps: "ten" })]),
			],
			["an entry target id that is not valid", entry, (c) => (c.data.targetId = "Bad Target!")],
			["a current protocol id that is a number", settings, (c) => (c.data.currentProtocolId = 5)],
		])("%s", async (_name, build, breakIt) => {
			const change = build();
			breakIt(change);
			const fields = expectBadRequest(await send({ cursor: 0, changes: [change] }));
			for (const path of fields) expect(path.startsWith("changes.0")).toBe(true);
		});

		it("names the index of the failing change", async () => {
			const bad = entry();
			bad.data.level = entryLevel(99);
			const fields = expectBadRequest(
				await send({ cursor: 0, changes: [entry(), protocol(), bad] })
			);
			expect(fields).toEqual(["changes.2.data.level.intensity"]);
		});
	});

	describe("a live entry's id must be `<date>:<targetId>`", () => {
		it.each([
			["another date", (c) => (c.id = entryId(day(1), TARGET))],
			["another target id", (c) => (c.id = entryId(day(0), "standard-legs"))],
			["the target id alone", (c) => (c.id = TARGET)],
		])(
			"400 bad_request naming changes.1.id when it has %s; nothing is stored, even the valid change before it",
			async (_name, mutate) => {
				const user = await registerUser();
				const good = entryChange(day(5), TARGET, stamp());
				const bad = entryChange(day(0), TARGET, stamp());
				mutate(bad);
				const res = await post(user, { cursor: 0, changes: [good, bad] });
				expect(res.status).toBe(400);
				expect(res.body.error.code).toBe("bad_request");
				// A malformed id (the last case) fails Zod's id pattern, a well-formed one that doesn't match fails the
				// server's check: either way the one path named is the id of the second change.
				expect(res.body.error.fields).toEqual(["changes.1.id"]);
				expect(await raw("entries").countDocuments()).toBe(0);
				expect(await raw("syncCounters").countDocuments()).toBe(0);
			}
		);

		it("ADR 0039: nor may an archived target's id differ from its target's", async () => {
			const user = await registerUser();
			const good = archivedTargetChange(TARGET, stamp());
			const bad = { ...archivedTargetChange("standard-legs", stamp()), id: "standard-back" };
			const res = await post(user, { cursor: 0, changes: [good, bad] });
			expect(res.status).toBe(400);
			expect(res.body.error.fields).toEqual(["changes.1.id"]);
			expect(await raw("archivedTargets").countDocuments()).toBe(0);
		});

		it("a tombstone has no data to check: any well-formed id is accepted", async () => {
			const user = await registerUser();
			const t = tombstone("entry", entryId(day(3), TARGET), stamp());
			const res = await post(user, { cursor: 0, changes: [t] });
			expect(res.status).toBe(200);
			expect(res.body.accepted).toEqual([refOf(t)]);
		});
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Push and pull

describe("POST /api/sync: push and pull", () => {
	it("an empty push on a new user: nothing, the request's cursor, and no counter is created", async () => {
		const user = await registerUser();
		const res = await post(user, { cursor: 0, changes: [] });
		expect(res.status).toBe(200);
		expect(res.body).toEqual({
			accepted: [],
			ignored: [],
			changes: [],
			cursor: 0,
			more: false,
			epoch: EPOCH,
		});
		expect(await raw("syncCounters").countDocuments()).toBe(0);
	});

	it("with nothing after the cursor, the answer's cursor is the request's", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		await pushOnly(user, [entryChange(day(0), TARGET, d.stamp())]);
		const res = await post(user, { cursor: 1, changes: [] });
		expect(res.body).toEqual({
			accepted: [],
			ignored: [],
			changes: [],
			cursor: 1,
			more: false,
			epoch: EPOCH,
		});
	});

	describe("#338: the name of the server's data", () => {
		const epochOf = async (user) => (await post(user, { cursor: 0, changes: [] })).body.epoch;

		it("is one for all accounts, also when the first requests come at once", async () => {
			const users = [await registerUser(), await registerUser()];
			const epochs = await Promise.all([...users, ...users, ...users].map(epochOf));
			expect(epochs[0]).toEqual(EPOCH);
			expect(new Set(epochs).size).toBe(1);
			expect(await epochOf(users[0])).toBe(epochs[0]);
			expect(await raw("syncEpochs").countDocuments()).toBe(1);
		});

		it("is a new one after a restore, which deletes it", async () => {
			const user = await registerUser();
			const before = await epochOf(user);
			await raw("syncEpochs").drop();
			const after = await epochOf(user);
			expect(after).toEqual(EPOCH);
			expect(after).not.toBe(before);
		});

		it("a fast clock's newer version, sent again after a restore, isn't taken for a retry of the older one", async () => {
			const user = await registerUser();
			const t = Date.now();
			const now = vi.spyOn(Date, "now");
			const edit = (time, level) =>
				entryChange(day(0), TARGET, stampAt(time, 0, "aaaaaaaaaaaaaaaa"), {
					level: entryLevel(level),
				});
			try {
				// The clock is an hour fast. The backup has the first edit, and the memory of its stamp
				now.mockReturnValue(t);
				await epochOf(user);
				await pushOnly(user, [edit(t + 3_600_000, 1)]);
				const backup = await raw("entries").findOne({});
				expect(backup.clamped).toBeDefined();
				// The second edit, ten minutes later, as every device then holds it: with the server's stamp
				const later = t + 600_000;
				now.mockReturnValue(later);
				await pushOnly(user, [edit(later + 3_600_000, 2)]);
				const { hlc } = await raw("entries").findOne({});
				const newest = { ...edit(later, 2), hlc };

				await raw("entries").replaceOne({ _id: backup._id }, backup);
				await raw("syncEpochs").drop();
				await epochOf(user); // tells the device
				const res = await post(user, { cursor: 0, changes: [newest] });
				expect(res.body.accepted).toEqual([refOf(newest)]);
				expect(await raw("entries").findOne({})).toMatchObject({ hlc, data: newest.data });
			} finally {
				now.mockRestore();
			}
		});
	});

	// ADR 0020: a pull reads the counter. A cursor beyond it (another account's, or from before a restore) would
	// otherwise skip every revision up to it for good (review of #127).
	it("a cursor beyond the user's counter starts again from 0", async () => {
		const user = await registerUser();
		expect((await post(user, { cursor: 41, changes: [] })).body).toEqual({
			accepted: [],
			ignored: [],
			changes: [],
			cursor: 0,
			more: false,
			epoch: EPOCH,
		});
		const d = createDevice(user, { now: at(0) });
		const change = entryChange(day(0), TARGET, d.stamp());
		await pushOnly(user, [change]);
		const res = await post(user, { cursor: 41, changes: [] });
		expect(res.body.changes.map((c) => c.hlc)).toEqual([change.hlc]);
		expect(res.body.cursor).toBe(1);
	});

	it("ADR 0020: the counter is the user's own: another user's higher one doesn't make a cursor valid", async () => {
		const other = await registerUser();
		const theirs = Array.from({ length: 50 }, (_, i) => entryChange(day(i), TARGET, stampAt(BASE)));
		expect((await post(other, { cursor: 0, changes: theirs })).body.cursor).toBe(50);
		const user = await registerUser();
		const change = entryChange(day(0), TARGET, stampAt(BASE));
		await post(user, { cursor: 0, changes: [change] });
		const { body } = await post(user, { cursor: 41, changes: [] });
		expect(body.changes).toEqual([{ ...change, rev: 1 }]);
		expect(body).toMatchObject({ cursor: 1, more: false });
	});

	it("assigns revisions in change order, and an ignored change leaves a gap", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const one = entryChange(day(0), TARGET, d.stamp());
		const two = protocolChange(randomUUID(), d.stamp());
		const three = settingsChange(d.stamp());
		const first = await post(user, { cursor: 0, changes: [one, two, three] });
		expect(first.body.changes.map((c) => c.rev)).toEqual([1, 2, 3]);
		expect(first.body.cursor).toBe(3);

		// A duplicate (ignored) and a new change: the push reserved revisions 4 and 5, so the new one is 5.
		const four = entryChange(day(1), TARGET, d.stamp());
		const second = await post(user, { cursor: 3, changes: [one, four] });
		expect(second.body.ignored).toEqual([refOf(one)]);
		expect(second.body.accepted).toEqual([refOf(four)]);
		expect(second.body.changes).toHaveLength(1);
		expect(second.body.changes[0]).toMatchObject({ id: four.id, rev: 5 });
		expect(second.body.cursor).toBe(5);
	});

	it("returns the changes merged across the three types in revision order, from any cursor", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const p = randomUUID();
		await pushOnly(user, [entryChange(day(0), TARGET, d.stamp())]);
		await pushOnly(user, [protocolChange(p, d.stamp())]);
		await pushOnly(user, [settingsChange(d.stamp(), p)]);
		await pushOnly(user, [entryChange(day(1), TARGET, d.stamp())]);
		const res = await post(user, { cursor: 0, changes: [] });
		expect(res.body.changes.map((c) => [c.rev, c.type])).toEqual([
			[1, "entry"],
			[2, "protocol"],
			[3, "settings"],
			[4, "entry"],
		]);
		expect(res.body.cursor).toBe(4);
		const rest = await post(user, { cursor: 2, changes: [] });
		expect(rest.body.changes.map((c) => c.rev)).toEqual([3, 4]);
	});

	it("a pulled change has exactly type, id, hlc, deleted, rev and data (no data for a tombstone), and no userId or _id", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const p = randomUUID();
		const entry = entryChange(day(0), TARGET, d.stamp(), {
			notes: "felt good",
			details: [lineData({ reps: 12 })],
			level: entryLevel(4),
		});
		const res = await post(user, {
			cursor: 0,
			changes: [
				entry,
				protocolChange(p, d.stamp()),
				settingsChange(d.stamp(), p),
				tombstone("protocol", randomUUID(), d.stamp()),
			],
		});
		expect(res.status).toBe(200);
		const [live, protocol, settings, dead] = res.body.changes;
		for (const change of [live, protocol, settings])
			expect(Object.keys(change).sort()).toEqual(["data", "deleted", "hlc", "id", "rev", "type"]);
		expect(Object.keys(dead).sort()).toEqual(["deleted", "hlc", "id", "rev", "type"]);
		expect(dead.deleted).toBe(true);
		// The data comes back as it was sent.
		expect(live.data).toEqual(entry.data);
		expect(settings.data).toEqual({ currentProtocolId: p });
	});

	it("two changes to one record in one request are applied in order: the second wins if newer, loses if older", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const older = entryChange(day(0), TARGET, d.stamp(), { level: entryLevel(1) });
		const newer = entryChange(day(0), TARGET, d.stamp(), { level: entryLevel(2) });

		const forward = await post(user, { cursor: 0, changes: [older, newer] });
		expect(forward.body.accepted).toEqual([refOf(older), refOf(newer)]);
		expect(forward.body.ignored).toEqual([]);
		expect(forward.body.changes).toHaveLength(1);
		expect(forward.body.changes[0]).toMatchObject({
			hlc: newer.hlc,
			data: { level: entryLevel(2) },
		});

		const other = entryChange(day(1), TARGET, d.stamp(), { level: entryLevel(3) });
		const stale = entryChange(day(1), TARGET, stampAt(BASE - 5000), { level: entryLevel(4) });
		const backward = await post(user, { cursor: 0, changes: [other, stale] });
		expect(backward.body.accepted).toEqual([refOf(other)]);
		expect(backward.body.ignored).toEqual([refOf(stale)]);
		expect(backward.body.changes.find((c) => c.id === other.id).data.level.intensity).toBe(3);
	});

	it("stores a tombstone without data, even over a live record", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		await pushOnly(user, [entryChange(day(0), TARGET, d.stamp())]);
		expect(await raw("entries").findOne({})).toHaveProperty("data");
		await pushOnly(user, [tombstone("entry", entryId(day(0), TARGET), d.stamp())]);
		const stored = await raw("entries").findOne({});
		expect(stored.deleted).toBe(true);
		expect(stored).not.toHaveProperty("data");
		const pulled = (await post(user, { cursor: 0, changes: [] })).body.changes;
		expect(pulled).toHaveLength(1);
		expect(pulled[0]).not.toHaveProperty("data");
	});

	it("stores each record as { userId (ObjectId), id, hlc, rev, size, deleted, data } in its own collection, with no version key", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const p = randomUUID();
		const dead = randomUUID();
		const changes = [
			protocolChange(p, d.stamp()),
			entryChange(day(0), TARGET, d.stamp()),
			settingsChange(d.stamp(), p),
			tombstone("protocol", dead, d.stamp()),
		];
		await pushOnly(user, changes);

		const find = (collection, id) => raw(collection).findOne({ id });
		const protocol = await find("protocols", p);
		expect(Object.keys(protocol).sort()).toEqual([
			"_id",
			"data",
			"deleted",
			"hlc",
			"id",
			"rev",
			"size",
			"userId",
		]);
		expect(protocol.userId).toBeInstanceOf(mongoose.Types.ObjectId);
		expect(protocol.userId.toString()).toBe(user.id);
		expect(protocol).toMatchObject({
			hlc: changes[0].hlc,
			rev: 1,
			deleted: false,
			data: changes[0].data,
		});
		expect(await find("entries", changes[1].id)).toMatchObject({
			rev: 2,
			deleted: false,
			data: changes[1].data,
		});
		expect(await find("settings", "settings")).toMatchObject({
			rev: 3,
			deleted: false,
			data: { currentProtocolId: p },
		});
		const tomb = await find("protocols", dead);
		expect(Object.keys(tomb).sort()).toEqual([
			"_id",
			"deleted",
			"hlc",
			"id",
			"rev",
			"size",
			"userId",
		]);
		expect(tomb).toMatchObject({ rev: 4, deleted: true });

		const counter = await raw("syncCounters").findOne({});
		expect(Object.keys(counter).sort()).toEqual(["_id", "bytes", "rev", "userId"]);
		expect(counter.userId.toString()).toBe(user.id);
		expect(counter.rev).toBe(4);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// The rules the client's sync tests take for granted: their fake server only replays scripted answers
// (client/test/unit/support/fake-sync-server.ts). Stamps and expected values are written out, never computed with the
// shared clock code, which is under test here too.

describe("POST /api/sync: last write wins, by stamp", () => {
	const STORED = "001700000000000:00002:9f3c1a7be2d04c55";

	describe("a change against the stored record", () => {
		it.each([
			["a later wall time", "001700000000001:00000:0000000000000001", true],
			["an earlier wall time", "001699999999999:99999:ffffffffffffffff", false],
			["the same time and a higher counter", "001700000000000:00003:0000000000000001", true],
			["the same time and a lower counter", "001700000000000:00001:ffffffffffffffff", false],
			["the same time and counter, a higher node", "001700000000000:00002:9f3c1a7be2d04c56", true],
			["the same time and counter, a lower node", "001700000000000:00002:9f3c1a7be2d04c54", false],
			["the same stamp and other data", STORED, false],
		])("ADR 0020: %s (%s): written = %s", async (_name, hlc, written) => {
			const user = await registerUser();
			const stored = entryChange(day(0), TARGET, STORED, { level: entryLevel(1) });
			await post(user, { cursor: 0, changes: [stored] });
			const incoming = entryChange(day(0), TARGET, hlc, { level: entryLevel(2) });
			const { body } = await post(user, { cursor: 1, changes: [incoming] });

			const ref = { type: "entry", id: stored.id, hlc };
			expect(body.accepted).toEqual(written ? [ref] : []);
			expect(body.ignored).toEqual(written ? [] : [ref]);
			// An ignored change gives the record no new revision, so a device that has it isn't sent it again.
			expect(body.changes).toEqual(written ? [{ ...incoming, rev: 2 }] : []);
			const records = await raw("entries").find({}).toArray();
			expect(records).toHaveLength(1);
			expect(records[0]).toMatchObject(
				written
					? { hlc, rev: 2, data: { level: entryLevel(2) } }
					: { hlc: STORED, rev: 1, data: { level: entryLevel(1) } }
			);
		});
	});

	describe("a tombstone, for every record type", () => {
		const OLDER = "001699999999999:00000:0000000000000001";
		const NEWER = "001700000000001:00000:0000000000000001";
		const id = randomUUID();
		const types = [
			["protocol", "protocols", id, (hlc) => protocolChange(id, hlc)],
			["entry", "entries", entryId(day(0), TARGET), (hlc) => entryChange(day(0), TARGET, hlc)],
			["settings", "settings", "settings", (hlc) => settingsChange(hlc)],
			["archivedTarget", "archivedTargets", TARGET, (hlc) => archivedTargetChange(TARGET, hlc)],
		];

		it.each(types)(
			"ADR 0020: %s: an older change can't bring a deleted record back, a newer one can",
			async (type, collection, recordId, live) => {
				const user = await registerUser();
				await post(user, { cursor: 0, changes: [tombstone(type, recordId, STORED)] });

				const older = await post(user, { cursor: 0, changes: [live(OLDER)] });
				expect(older.body.ignored).toEqual([{ type, id: recordId, hlc: OLDER }]);
				expect(older.body.changes).toEqual([
					{ type, id: recordId, hlc: STORED, deleted: true, rev: 1 },
				]);
				const kept = await raw(collection).findOne({});
				expect(kept).toMatchObject({ hlc: STORED, deleted: true });
				expect(kept).not.toHaveProperty("data");

				const newer = live(NEWER);
				const revived = await post(user, { cursor: 0, changes: [newer] });
				expect(revived.body.accepted).toEqual([{ type, id: recordId, hlc: NEWER }]);
				expect(revived.body.changes).toEqual([{ ...newer, rev: 3 }]);
			}
		);

		it.each(types)(
			"ADR 0020: %s: an older tombstone doesn't delete a newer record",
			async (type, collection, recordId, live) => {
				const user = await registerUser();
				const record = live(STORED);
				await post(user, { cursor: 0, changes: [record] });
				const res = await post(user, { cursor: 0, changes: [tombstone(type, recordId, OLDER)] });
				expect(res.body.ignored).toEqual([{ type, id: recordId, hlc: OLDER }]);
				expect(res.body.changes).toEqual([{ ...record, rev: 1 }]);
				expect(await raw(collection).findOne({})).toMatchObject({
					hlc: STORED,
					deleted: false,
					data: record.data,
				});
			}
		);
	});

	// ADR 0022: the starter protocol and the settings the app writes itself carry the floor stamp (wall 0, counter 0).
	describe("a device that joins an account pushes its defaults with the floor stamp", () => {
		const FLOOR = "000000000000000:00000:1111111111111111";
		const defaults = [
			protocolChange("standard", FLOOR, protocolData({ name: "Starter" })),
			settingsChange(FLOOR, "standard"),
		];

		it("ADR 0022: they lose to the account's own records, which come back in the same answer", async () => {
			const user = await registerUser();
			const current = randomUUID();
			const account = [
				protocolChange("standard", STORED, protocolData({ name: "Edited starter" })),
				protocolChange(current, STORED, protocolData({ name: "Account current" })),
				settingsChange(STORED, current),
			];
			await post(user, { cursor: 0, changes: account });

			const entry = entryChange(day(0), TARGET, "001700000000005:00000:1111111111111111");
			const { body } = await post(user, { cursor: 0, changes: [entry, ...defaults] });
			expect(body.accepted).toEqual([{ type: "entry", id: entry.id, hlc: entry.hlc }]);
			expect(body.ignored).toEqual([
				{ type: "protocol", id: "standard", hlc: FLOOR },
				{ type: "settings", id: "settings", hlc: FLOOR },
			]);
			expect(body.changes).toEqual([
				{ ...account[0], rev: 1 },
				{ ...account[1], rev: 2 },
				{ ...account[2], rev: 3 },
				{ ...entry, rev: 4 },
			]);
			expect((await raw("protocols").findOne({ id: "standard" })).data.name).toBe("Edited starter");
			expect((await raw("settings").findOne({})).data).toEqual({ currentProtocolId: current });
		});

		it("ADR 0022: a new account stores them, and any real edit then replaces them", async () => {
			const user = await registerUser();
			const first = await post(user, { cursor: 0, changes: defaults });
			expect(first.body.accepted).toHaveLength(2);
			const edit = protocolChange("standard", STORED, protocolData({ name: "Edited starter" }));
			const second = await post(user, { cursor: 2, changes: [edit] });
			expect(second.body.accepted).toEqual([{ type: "protocol", id: "standard", hlc: STORED }]);
			expect(second.body.changes).toEqual([{ ...edit, rev: 3 }]);
		});
	});

	it("ADR 0020: a lost answer followed by an edit: the edit is stored over the first push, as one record", async () => {
		const user = await registerUser();
		const first = entryChange(day(0), TARGET, STORED, { level: entryLevel(1) });
		const other = entryChange(day(1), TARGET, "001700000000000:00003:9f3c1a7be2d04c55");
		// The answer to this push is lost, so the cursor stays 0 and both records stay in the outbox...
		expect((await post(user, { cursor: 0, changes: [first, other] })).status).toBe(200);
		// ...and one of them is edited before the retry.
		const edit = entryChange(day(0), TARGET, "001700000000009:00000:9f3c1a7be2d04c55", {
			level: entryLevel(2),
		});
		const { body } = await post(user, { cursor: 0, changes: [edit, other] });
		expect(body.accepted).toEqual([{ type: "entry", id: edit.id, hlc: edit.hlc }]);
		expect(body.ignored).toEqual([{ type: "entry", id: other.id, hlc: other.hlc }]);
		expect(body.changes).toEqual([
			{ ...other, rev: 2 },
			{ ...edit, rev: 3 },
		]);
		expect(await raw("entries").countDocuments()).toBe(2);
	});
});

describe("POST /api/sync: the cursor when a request also pushes", () => {
	// Three records another device pushed: revisions 1 to 3
	const others = [0, 1, 2].map((i) =>
		entryChange(day(i), TARGET, `00170000000000${i}:00000:9f3c1a7be2d04c55`)
	);
	const mine = [10, 11].map((i) =>
		entryChange(day(i), TARGET, `0017000000000${i}:00000:1111111111111111`)
	);

	it("ADR 0020: the answer holds what came after the cursor, the pushed changes last", async () => {
		const user = await registerUser();
		await post(user, { cursor: 0, changes: others });
		const { body } = await post(user, { cursor: 1, changes: mine });
		expect(body.changes).toEqual([
			{ ...others[1], rev: 2 },
			{ ...others[2], rev: 3 },
			{ ...mine[0], rev: 4 },
			{ ...mine[1], rev: 5 },
		]);
		expect(body).toMatchObject({ cursor: 5, more: false });
	});

	it("ADR 0020: a cursor beyond the counter, even after the push, starts again from 0", async () => {
		const user = await registerUser();
		await post(user, { cursor: 0, changes: others });
		const { body } = await post(user, { cursor: 41, changes: mine });
		expect(body.accepted).toHaveLength(2);
		expect(body.changes.map((c) => c.rev)).toEqual([1, 2, 3, 4, 5]);
		expect(body).toMatchObject({ cursor: 5, more: false });
	});

	it("#225: ADR 0020: a cursor beyond the counter that the push raises past it starts again from 0", async () => {
		const user = await registerUser();
		await post(user, { cursor: 0, changes: others });
		const { body } = await post(user, { cursor: 4, changes: mine });
		expect(body.changes.map((c) => c.rev)).toEqual([1, 2, 3, 4, 5]);
	});

	it("#225: a cursor at the counter doesn't start again when it comes with a push", async () => {
		const user = await registerUser();
		await post(user, { cursor: 0, changes: others });
		const { body } = await post(user, { cursor: 3, changes: mine });
		expect(body.changes.map((c) => c.rev)).toEqual([4, 5]);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Paging

describe("POST /api/sync: names that new accounts and publishing refuse", () => {
	it("#423: a protocol that already has one goes on syncing", async () => {
		const user = await registerUser();
		const [writer, reader] = [createDevice(user), createDevice(user)];
		const changes = ["\u200b", "Strength\u202e"].map((name) =>
			protocolChange(randomUUID(), writer.stamp(), protocolData({ name }))
		);
		expect((await writer.push(changes)).accepted).toEqual(changes.map(refOf));
		await reader.pull();
		expect(reader.live("protocol").map((c) => c.data.name)).toEqual(["\u200b", "Strength\u202e"]);
	});
});

describe("POST /api/sync: a pull reads one snapshot", () => {
	it("#423: a push that lands between two reads of a pull is delivered whole by the next one", async () => {
		const user = await registerUser();
		const [writer, reader] = [createDevice(user), createDevice(user)];
		const protocol = protocolChange(randomUUID(), writer.stamp());
		const entry = entryChange(day(0), TARGET, writer.stamp());

		// The entries are read after the protocols: the push comes in between
		const { collection } = EntryRecord;
		const find = collection.find.bind(collection);
		let isPushed = false;
		const spy = vi.spyOn(collection, "find").mockImplementationOnce((...args) => {
			const cursor = find(...args);
			const toArray = cursor.toArray.bind(cursor);
			cursor.toArray = async () => {
				await writer.push([protocol, entry]);
				isPushed = true;
				return toArray();
			};
			return cursor;
		});
		try {
			await reader.pull();
		} finally {
			spy.mockRestore();
		}
		expect(isPushed).toBe(true);
		await reader.pull();
		expect(view(reader)).toEqual(view(writer));
		expect(reader.records.size).toBe(2);
	});
});

describe("POST /api/sync: pull paging", () => {
	/**
	 * Stores changes as pushing them would have, without the pushes: the next revisions of the user's counter, one insert
	 * per collection. These tests need hundreds of records to page over, and pushing them (a read and a write each, in
	 * requests of 100, each also answering with a page) is most of their time; the push has its own tests. Each change is
	 * still checked against the shared schema, as a push would.
	 */
	async function store(user, changes) {
		const userId = new mongoose.Types.ObjectId(user.id);
		const counter = await SyncCounter.findOneAndUpdate(
			{ userId },
			{ $inc: { rev: changes.length } },
			{ upsert: true, returnDocument: "after", lean: true }
		);
		const first = counter.rev - changes.length + 1;
		const records = { protocol: [], entry: [], settings: [] };
		for (const [i, change] of changes.entries()) {
			shared.Change.parse(change);
			const { type, id, hlc, deleted, data } = change;
			records[type].push({
				userId,
				id,
				hlc,
				rev: first + i,
				deleted,
				...(deleted ? {} : { data }),
			});
		}
		await ProtocolRecord.insertMany(records.protocol);
		await EntryRecord.insertMany(records.entry);
		await SettingsRecord.insertMany(records.settings);
	}

	/** `n` entries on distinct days from day `from`, all stamped by one device. */
	const entries = (device, n, from = 0) =>
		Array.from({ length: n }, (_, i) => entryChange(day(from + i), TARGET, device.stamp()));

	it("ADR 0020: sends at most 500 changes with more: true, and the next page continues with no change missed or repeated", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		// Mixed types, so a page boundary falls inside a merge of two collections: 300 entries and 200 protocols...
		const all = [
			...entries(d, 100, 0),
			...Array.from({ length: 100 }, () => protocolChange(randomUUID(), d.stamp())),
			...entries(d, 100, 100),
			...Array.from({ length: 100 }, () => protocolChange(randomUUID(), d.stamp())),
			...entries(d, 100, 200),
		];
		await store(user, all);

		// Exactly 500 changes fit one page: nothing is left.
		const exact = await post(user, { cursor: 0, changes: [] });
		expect(exact.body.changes).toHaveLength(SYNC_LIMITS.pullMaxChanges);
		expect(exact.body.more).toBe(false);
		expect(exact.body.cursor).toBe(500);

		// ...and 20 more protocols make 520.
		const extra = Array.from({ length: 20 }, () => protocolChange(randomUUID(), d.stamp()));
		await store(user, extra);

		const pages = [];
		let cursor = 0;
		for (;;) {
			const res = await post(user, { cursor, changes: [] });
			expect(res.status).toBe(200);
			pages.push(res.body);
			if (!res.body.more) break;
			expect(res.body.cursor).toBeGreaterThan(cursor);
			cursor = res.body.cursor;
		}
		expect(pages).toHaveLength(2);
		expect(pages[0].changes).toHaveLength(500);
		expect(pages[0].more).toBe(true);
		expect(pages[0].cursor).toBe(500);
		expect(pages[1].changes).toHaveLength(20);
		expect(pages[1].more).toBe(false);
		expect(pages[1].cursor).toBe(520);

		const revs = pages.flatMap((p) => p.changes.map((c) => c.rev));
		expect(revs).toEqual(Array.from({ length: 520 }, (_, i) => i + 1));
		const keys = pages.flatMap((p) => p.changes.map((c) => `${c.type}:${c.id}`));
		expect(new Set(keys).size).toBe(520);
		expect(keys).toEqual([...all, ...extra].map((c) => `${c.type}:${c.id}`));

		// A device pages on its own.
		const reader = createDevice(user);
		expect(await reader.pull()).toBe(2);
		expect(reader.records.size).toBe(520);
		expect(reader.cursor).toBe(520);
	});

	it("ADR 0020: a push whose answer has more pages returns the first page, and the next request (no changes) continues", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		await store(user, entries(d, 500));
		const latest = entryChange(day(600), TARGET, d.stamp());
		const res = await post(user, { cursor: 0, changes: [latest] });
		expect(res.body.accepted).toEqual([refOf(latest)]);
		expect(res.body.changes).toHaveLength(500);
		expect(res.body.more).toBe(true);
		const next = await post(user, { cursor: res.body.cursor, changes: [] });
		expect(next.body.changes.map((c) => c.id)).toEqual([latest.id]);
		expect(next.body.more).toBe(false);
	});

	it("ADR 0020: records written between two pages move to the end: nothing is missed, and the last copy is the newest", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const all = entries(d, 502);
		await store(user, all);
		const first = await post(user, { cursor: 0, changes: [] });
		expect(first.body).toMatchObject({ cursor: 500, more: true });

		// Meanwhile another device edits a record of page 1 and one of page 2, and adds one.
		const b = createDevice(user, { now: at(5000) });
		const sentEdit = entryChange(day(0), TARGET, b.stamp(), { level: entryLevel(1) });
		const waitingEdit = entryChange(day(500), TARGET, b.stamp(), { level: entryLevel(2) });
		const added = entryChange(day(900), TARGET, b.stamp());
		await pushOnly(user, [sentEdit, waitingEdit, added]);

		const second = await post(user, { cursor: 500, changes: [] });
		expect(second.body.changes).toEqual([
			{ ...all[501], rev: 502 },
			{ ...sentEdit, rev: 503 },
			{ ...waitingEdit, rev: 504 },
			{ ...added, rev: 505 },
		]);
		expect(second.body).toMatchObject({ cursor: 505, more: false });
	});

	it("ADR 0020: stops a page once its serialized size passes 1 MB, always sends at least one change, and loses none", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		// A protocol as large as the schemas allow in ASCII: about 80 kB.
		const big = (name) =>
			protocolChange(
				randomUUID(),
				d.stamp(),
				protocolData({
					name,
					description: "d".repeat(2000),
					targets: Array.from({ length: 40 }, () =>
						targetData(randomUUID(), {
							name: "n".repeat(50),
							description: "x".repeat(1000),
							levels: Array.from({ length: 6 }, (_, i) => ({
								id: `l${i}`,
								label: "L".repeat(30),
								intensity: 5,
								recovery: 2,
							})),
							metrics: Array.from({ length: 3 }, (_, i) => ({
								id: `p${i}`,
								label: "P".repeat(30),
								type: "number",
								default: 1,
							})),
						})
					),
					sources: Array.from({ length: 20 }, () => ({
						id: randomUUID(),
						name: "N".repeat(100),
						author: "A".repeat(100),
						allowRepublish: true,
					})),
				})
			);
		const protocols = Array.from({ length: 20 }, (_, i) => big(`Big ${i}`));
		const size = (value) => Buffer.byteLength(JSON.stringify(value));
		const oneChange = size(protocols[0]) + 20;
		// The test only means something if all 20 together are well past one page.
		expect(oneChange * protocols.length).toBeGreaterThan(SYNC_LIMITS.pullMaxBytes + 2 * oneChange);
		await store(user, protocols);

		const pages = [];
		let cursor = 0;
		for (;;) {
			const res = await post(user, { cursor, changes: [] });
			expect(res.status).toBe(200);
			pages.push(res.body);
			if (!res.body.more) break;
			cursor = res.body.cursor;
		}
		expect(pages.length).toBeGreaterThanOrEqual(2);
		for (const page of pages) {
			expect(page.changes.length).toBeGreaterThanOrEqual(1);
			// The page stops once it passes the limit: the last change may be the one that crossed it, so without it the
			// page is within the limit, and a page that stopped early would be more than one change short of it.
			expect(size(page.changes.slice(0, -1))).toBeLessThanOrEqual(SYNC_LIMITS.pullMaxBytes);
			if (page.more)
				expect(size(page.changes)).toBeGreaterThan(SYNC_LIMITS.pullMaxBytes - 2 * oneChange);
		}
		const ids = pages.flatMap((p) => p.changes.map((c) => c.id));
		expect(ids).toEqual(protocols.map((p) => p.id));
		expect(pages.at(-1).cursor).toBe(20);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Limits

describe("POST /api/sync: body limit", () => {
	const size = (body) => Buffer.byteLength(JSON.stringify(body));

	it("ADR 0032: accepts the largest valid protocol (40 targets x 6 levels x 3 metrics, all hidden, 20 sources) in a 3-byte script", async () => {
		const user = await registerUser();
		const change = protocolChange(randomUUID(), stampAt(BASE), largestProtocol());
		const body = { cursor: 0, changes: [change] };
		// About 216 kB: past the global 100 kB limit, under this path's 256 kB.
		expect(size(body)).toBeGreaterThan(150_000);
		expect(size(body)).toBeLessThan(SYNC_LIMITS.serverBodyLimitBytes);
		const res = await post(user, body);
		expect(res.status).toBe(200);
		expect(res.body.accepted).toHaveLength(1);
		expect(res.body.changes[0].data).toEqual(change.data);
	});

	it("ADR 0032: accepts the largest valid entry (20 lines of 3 values, 1000 characters of notes in a 3-byte script)", async () => {
		const user = await registerUser();
		const change = entryChange(day(0), TARGET, stampAt(BASE), largestEntryData(day(0), TARGET));
		const body = { cursor: 0, changes: [change] };
		expect(size(body)).toBeLessThan(10_000);
		const res = await post(user, body);
		expect(res.status).toBe(200);
		expect(res.body.accepted).toHaveLength(1);
		expect(res.body.changes[0].data).toEqual(change.data);
	});

	it("413 payload_too_large for a body of 300 kB, and nothing is stored", async () => {
		const user = await registerUser();
		// No valid change is this big, so the body is invalid too: the limit answers before the schema does.
		const change = protocolChange(
			randomUUID(),
			stampAt(BASE),
			protocolData({ description: "x".repeat(300_000) })
		);
		const body = { cursor: 0, changes: [change] };
		expect(size(body)).toBeGreaterThan(300_000);
		const res = await post(user, body);
		expect(res.status).toBe(413);
		expect(res.body).toEqual({
			error: { code: "payload_too_large", message: "Request body too large" },
		});
		expect(await raw("protocols").countDocuments()).toBe(0);
	});

	it("the larger limit is for this path only: 150 kB to another endpoint is still 413", async () => {
		const user = await registerUser();
		// Sign-in keeps the default limit.
		const res = await authed("post", "/api/auth/sign-in/email", user.token).send({
			email: user.email,
			password: "c".repeat(150_000),
		});
		expect(res.status).toBe(413);
		expect(res.body.error.code).toBe("payload_too_large");
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Per-user scoping (replaces #35)

describe("per-user scoping", () => {
	it("two users with the same protocol id `standard` neither see nor overwrite each other's", async () => {
		const ann = await registerUser();
		const bob = await registerUser();
		const a = createDevice(ann, { now: at(0) });
		const b = createDevice(bob, { now: at(10_000) });

		await a.push([
			protocolChange("standard", a.stamp(), protocolData({ name: "Ann's standard" })),
			settingsChange(a.stamp(), "standard"),
		]);
		// Bob's stamp is newer than Ann's, so if records were shared across users Bob would overwrite Ann's.
		const res = await b.push([
			protocolChange("standard", b.stamp(), protocolData({ name: "Bob's standard" })),
		]);
		expect(res.accepted).toHaveLength(1);
		expect(res.ignored).toEqual([]);

		// Each pulls only their own records and revisions (counters are per user, so both start at 1).
		expect(res.changes).toHaveLength(1);
		expect(res.changes[0]).toMatchObject({
			id: "standard",
			rev: 1,
			data: { name: "Bob's standard" },
		});
		await a.pull();
		expect(a.records.size).toBe(2);
		expect(a.get("protocol", "standard").data.name).toBe("Ann's standard");
		expect(b.get("settings", "settings")).toBeUndefined();

		// A tombstone from Bob doesn't touch Ann's either.
		await b.push([tombstone("protocol", "standard", b.stamp())]);
		await a.pull();
		expect(a.get("protocol", "standard")).toMatchObject({
			deleted: false,
			data: { name: "Ann's standard" },
		});

		expect(await raw("protocols").countDocuments({ id: "standard" })).toBe(2);
		expect(await raw("syncCounters").countDocuments()).toBe(2);
	});

	it("the user id comes from the session: a userId in the request is rejected, never used", async () => {
		const ann = await registerUser();
		const bob = await registerUser();
		const res = await post(ann, { cursor: 0, changes: [], userId: bob.id });
		expect(res.status).toBe(400);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// The data model (ADR 0021; replaces #41 and #65)

describe("data model", () => {
	const records = [
		["ProtocolRecord", ProtocolRecord, "protocols"],
		["EntryRecord", EntryRecord, "entries"],
		["SettingsRecord", SettingsRecord, "settings"],
		["ArchivedTargetRecord", ArchivedTargetRecord, "archivedTargets"],
	];
	const doc = (overrides = {}) => ({
		userId: new mongoose.Types.ObjectId(),
		id: "standard",
		hlc: stampAt(BASE),
		rev: 1,
		deleted: false,
		data: { anything: true },
		...overrides,
	});
	const byKey = (indexes, key) =>
		indexes.find((i) => JSON.stringify(i.key) === JSON.stringify(key));

	it("uses the collections protocols, entries, settings, archivedTargets, syncCounters and publicProtocols", () => {
		for (const [, Model, name] of records) expect(Model.collection.name).toBe(name);
		expect(SyncCounter.collection.name).toBe("syncCounters");
		expect(PublicProtocol.collection.name).toBe("publicProtocols");
	});

	describe.each(records)("%s", (_name, Model) => {
		it("fails with E11000 on a second record with the same { userId, id }, and allows the same id for another user (#65)", async () => {
			await Model.init();
			const userId = new mongoose.Types.ObjectId();
			await Model.create(doc({ userId }));
			await expect(Model.create(doc({ userId, rev: 2 }))).rejects.toMatchObject({ code: 11000 });
			await expect(Model.create(doc())).resolves.toBeDefined();
			expect(await Model.countDocuments()).toBe(2);
		});

		it("has the indexes { userId, id } (unique) and { userId, rev }", async () => {
			await Model.init();
			const indexes = await Model.collection.indexes();
			expect(byKey(indexes, { userId: 1, id: 1 })?.unique).toBe(true);
			expect(byKey(indexes, { userId: 1, rev: 1 })).toBeDefined();
		});

		it('strict: "throw": saving a record with an unknown top-level field throws, and nothing is stored (#41)', async () => {
			const save = async () => {
				const record = new Model({ ...doc(), isAdmin: true });
				await record.save();
			};
			await expect(save()).rejects.toThrow(/isAdmin|strict/i);
			await expect(Model.create({ ...doc(), isAdmin: true })).rejects.toThrow(/isAdmin|strict/i);
			expect(await Model.countDocuments()).toBe(0);
		});

		it.each(["userId", "id", "hlc", "rev", "deleted"])("requires %s", async (field) => {
			const incomplete = doc();
			delete incomplete[field];
			await expect(Model.create(incomplete)).rejects.toThrow();
			expect(await Model.countDocuments()).toBe(0);
		});

		it("stores a tombstone without data, and no version key", async () => {
			const { data: _data, ...tombstoneDoc } = doc({ deleted: true });
			await Model.create(tombstoneDoc);
			const stored = await Model.collection.findOne({});
			expect(stored).not.toHaveProperty("data");
			expect(stored).not.toHaveProperty("__v");
		});
	});

	describe("SyncCounter", () => {
		it("fails with E11000 on a second counter for a user", async () => {
			await SyncCounter.init();
			const userId = new mongoose.Types.ObjectId();
			await SyncCounter.create({ userId, rev: 1 });
			await expect(SyncCounter.create({ userId, rev: 2 })).rejects.toMatchObject({ code: 11000 });
			expect(await SyncCounter.countDocuments()).toBe(1);
		});

		it("is strict: an unknown field throws", async () => {
			await expect(
				SyncCounter.create({ userId: new mongoose.Types.ObjectId(), rev: 1, extra: 1 })
			).rejects.toThrow(/extra|strict/i);
		});
	});

	describe("PublicProtocol", () => {
		it("P-9: has a unique id and the indexes { publishedAt: -1, id: -1 } and { authorId: 1 }", async () => {
			await PublicProtocol.init();
			const indexes = await PublicProtocol.collection.indexes();
			expect(byKey(indexes, { id: 1 })?.unique).toBe(true);
			expect(byKey(indexes, { publishedAt: -1, id: -1 })).toBeDefined();
			expect(byKey(indexes, { authorId: 1 })).toBeDefined();
			const published = {
				id: randomUUID(),
				authorId: new mongoose.Types.ObjectId(),
				author: "Ann",
				name: "N",
				description: "D",
				targets: [],
				sources: [],
				allowRepublish: true,
				publishedAt: new Date(),
			};
			await PublicProtocol.create(published);
			await expect(
				PublicProtocol.create({ ...published, authorId: new mongoose.Types.ObjectId() })
			).rejects.toMatchObject({ code: 11000 });
		});
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Transactions

describe("a push is one transaction", () => {
	/**
	 * Lets the push's write to the model's collection fail once it has happened, so a leftover would show that nothing was
	 * rolled back.
	 */
	function failAfterWriting(Model) {
		const { collection } = Model;
		const original = collection.bulkWrite.bind(collection);
		return vi.spyOn(collection, "bulkWrite").mockImplementation(async (...args) => {
			await original(...args);
			throw new Error("boom: forced failure");
		});
	}

	it("a failure after the changes are written leaves no change and no counter increment", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		// One earlier push, so a counter and a record exist to be left alone.
		await pushOnly(user, [settingsChange(d.stamp())]);
		expect((await raw("syncCounters").findOne({})).rev).toBe(1);

		const changes = [0, 1, 2].map((i) => entryChange(day(i), TARGET, d.stamp()));
		const failing = failAfterWriting(EntryRecord);
		try {
			const res = await post(user, { cursor: 0, changes });
			expect(failing).toHaveBeenCalled();
			expect(res.status).toBe(500);
			expect(res.body).toEqual({ error: { code: "internal", message: "Something went wrong" } });
		} finally {
			failing.mockRestore();
		}

		expect(await raw("entries").countDocuments()).toBe(0);
		expect((await raw("syncCounters").findOne({})).rev).toBe(1);
		expect(await raw("settings").countDocuments()).toBe(1);

		// The same push, now that nothing fails, is a clean first attempt: revisions continue from 1.
		const retry = await post(user, { cursor: 1, changes });
		expect(retry.status).toBe(200);
		expect(retry.body.accepted).toEqual(changes.map(refOf));
		expect(retry.body.changes.map((c) => c.rev)).toEqual([2, 3, 4]);
	});

	it("#423: takes the same few commands for a hundred changes as for one of each type", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const { client } = mongoose.connection;
		const commands = [];
		const count = ({ commandName }) => commands.push(commandName);
		const push = async (changes) => {
			commands.length = 0;
			await pushOnly(user, changes);
			return commands.length;
		};
		client.on("commandStarted", count);
		try {
			const few = await push([entryChange(day(0), TARGET, d.stamp()), settingsChange(d.stamp())]);
			const many = await push([
				...Array.from({ length: 99 }, (_, i) => entryChange(day(i), TARGET, d.stamp())),
				settingsChange(d.stamp()),
			]);
			expect(few).toBeGreaterThan(4); // it does count
			expect(many).toBeLessThanOrEqual(few + 6); // the pull reads its page in batches
		} finally {
			client.off("commandStarted", count);
		}
	});

	it("#423: a transaction that runs again answers for its last run only", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const stale = settingsChange(d.stamp());
		await pushOnly(user, [settingsChange(d.stamp())]);
		const changes = [stale, entryChange(day(0), TARGET, d.stamp())];

		// The first commit loses against another write, so the driver starts the transaction over
		const { ClientSession } = mongoose.mongo;
		const conflict = new mongoose.mongo.MongoServerError({ message: "forced conflict", code: 112 });
		conflict.addErrorLabel("TransientTransactionError");
		const commit = vi
			.spyOn(ClientSession.prototype, "commitTransaction")
			.mockImplementationOnce(async function () {
				await this.abortTransaction();
				throw conflict;
			});
		let res;
		try {
			res = await post(user, { cursor: 0, changes });
			expect(commit.mock.calls.length).toBeGreaterThanOrEqual(2);
		} finally {
			commit.mockRestore();
		}
		expect(res.status).toBe(200);
		expect(res.body.accepted).toEqual([refOf(changes[1])]);
		expect(res.body.ignored).toEqual([refOf(stale)]);
	});

	it("a failure on a new user's first push leaves no counter behind", async () => {
		const user = await registerUser();
		const d = createDevice(user, { now: at(0) });
		const changes = [0, 1].map((i) => entryChange(day(i), TARGET, d.stamp()));
		const failing = failAfterWriting(EntryRecord);
		try {
			expect((await post(user, { cursor: 0, changes })).status).toBe(500);
		} finally {
			failing.mockRestore();
		}
		expect(await raw("syncCounters").countDocuments()).toBe(0);
		expect(await raw("entries").countDocuments()).toBe(0);
	});
});

// Not a test of sync: keeps the helpers honest, since every scenario above leans on them.
describe("test helpers", () => {
	it("a device's clock stamps are strictly increasing and carry its node", () => {
		const device = createDevice({ token: "" }, { node: "0123456789abcdef", now: at(0) });
		const a = device.stamp();
		const b = device.stamp();
		expect(b > a).toBe(true);
		expect(shared.parseHlc(a).node).toBe("0123456789abcdef");
	});

	it("factories produce changes the shared schema accepts", () => {
		const stamp = stampAt(BASE);
		const changes = [
			entryChange(day(0), TARGET, stamp),
			protocolChange(randomUUID(), stamp),
			settingsChange(stamp),
			tombstone("entry", entryId(day(0), TARGET), stamp),
		];
		for (const change of changes) expect(shared.Change.safeParse(change).success).toBe(true);
		expect(shared.SyncRequest.safeParse({ cursor: 0, changes }).success).toBe(true);
	});
});

// ------------------------------------------------------------------------------------------------------------------
// Clamped stamps (review of #127): a clamped stamp is clamped again, later, on a retry

describe("POST /api/sync: clamped stamps", () => {
	const FAST = "aaaaaaaaaaaaaaaa";

	it("ADR 0020: #135: a retried push of a clamped stamp is ignored: it doesn't overwrite a newer edit from another device", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			// Device A's clock is 1 hour fast.
			now.mockReturnValue(t);
			const x = entryChange(day(0), TARGET, stampAt(t + 3_600_000, 0, FAST), {
				level: entryLevel(1),
			});
			const first = await post(user, { cursor: 0, changes: [x] });
			expect(first.body.accepted).toEqual([refOf(x)]);

			// Device B pulls it, and 70 s later makes a newer edit.
			now.mockReturnValue(t + 70_000);
			const b = shared.createClock("bbbbbbbbbbbbbbbb", () => t + 70_000);
			b.receive(first.body.changes[0].hlc);
			const y = entryChange(day(0), TARGET, b.tick(), { level: entryLevel(2) });
			expect((await post(user, { cursor: 0, changes: [y] })).body.accepted).toEqual([refOf(y)]);

			// A's first answer was lost: it sends X again.
			now.mockReturnValue(t + 80_000);
			const retry = await post(user, { cursor: 0, changes: [x] });
			expect(retry.body.accepted).toEqual([]);
			expect(retry.body.ignored).toEqual([refOf(x)]);
			expect(retry.body.changes).toEqual([
				expect.objectContaining({
					hlc: y.hlc,
					rev: 3, // a revision of its own, so that A gets the record even if it skipped it before (#135)
					data: expect.objectContaining({ level: entryLevel(2) }),
				}),
			]);
		} finally {
			now.mockRestore();
		}
	});

	it("a retried push of a clamped stamp that was ignored stays ignored", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			now.mockReturnValue(t);
			// Stored first: a stamp at the clamp limit.
			const kept = entryChange(day(0), TARGET, stampAt(t + 60_000, 5, "cccccccccccccccc"), {
				level: entryLevel(1),
			});
			await pushOnly(user, [kept]);
			// An hour fast, but clamped below the stored stamp: ignored.
			const x = entryChange(day(0), TARGET, stampAt(t + 3_600_000, 0, FAST), {
				level: entryLevel(2),
			});
			expect((await post(user, { cursor: 0, changes: [x] })).body.ignored).toEqual([refOf(x)]);
			// Later, its clamp would pass the stored stamp; it's still the same change, so it stays ignored.
			now.mockReturnValue(t + 30_000);
			const retry = await post(user, { cursor: 0, changes: [x] });
			expect(retry.body.ignored).toEqual([refOf(x)]);
			expect(retry.body.changes).toEqual([
				expect.objectContaining({
					hlc: kept.hlc,
					data: expect.objectContaining({ level: entryLevel(1) }),
				}),
			]);
		} finally {
			now.mockRestore();
		}
	});

	it("#135: a device whose clamped change lost gets the stored record again, also one it had pulled before", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			now.mockReturnValue(t);
			const kept = entryChange(day(0), TARGET, stampAt(t + 60_000, 5, "cccccccccccccccc"), {
				level: entryLevel(1),
			});
			const { cursor } = await pushOnly(user, [kept]);
			const x = entryChange(day(0), TARGET, stampAt(t + 3_600_000, 0, FAST), {
				level: entryLevel(2),
			});
			// Once because the clamped stamp loses, once as a retry
			let seen = cursor;
			for (let i = 0; i < 2; i++) {
				const { body } = await post(user, { cursor: seen, changes: [x] });
				expect(body.ignored).toEqual([refOf(x)]);
				expect(body.changes).toEqual([
					expect.objectContaining({
						hlc: kept.hlc,
						data: expect.objectContaining({ level: entryLevel(1) }),
					}),
				]);
				seen = body.cursor;
			}
			// A change that is simply older isn't sent back: its device knows that it lost
			const old = entryChange(day(0), TARGET, stampAt(t - 1000), { level: entryLevel(3) });
			expect((await post(user, { cursor: seen, changes: [old] })).body).toMatchObject({
				ignored: [refOf(old)],
				changes: [],
			});
		} finally {
			now.mockRestore();
		}
	});

	it("two clamped edits of one record in one request keep their order: the later sent stamp wins", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			now.mockReturnValue(t);
			// Clamped, both get the same wall time, and the older one has the larger counter.
			const older = entryChange(day(0), TARGET, stampAt(t + 3_600_000, 3, FAST), {
				level: entryLevel(1),
			});
			const newer = entryChange(day(0), TARGET, stampAt(t + 3_600_005, 0, FAST), {
				level: entryLevel(2),
			});
			const forward = await post(user, { cursor: 0, changes: [older, newer] });
			expect(forward.body.accepted).toEqual([refOf(older), refOf(newer)]);
			expect(forward.body.changes).toEqual([
				expect.objectContaining({ data: expect.objectContaining({ level: entryLevel(2) }) }),
			]);
			// The stored stamp never goes back: it is still the older edit's, with the larger counter
			expect(forward.body.changes[0].hlc).toBe(stampAt(t + 60_000, 3, FAST));

			const other = day(1);
			const a = entryChange(other, TARGET, stampAt(t + 3_600_005, 0, FAST), {
				level: entryLevel(3),
			});
			const b = entryChange(other, TARGET, stampAt(t + 3_600_000, 3, FAST), {
				level: entryLevel(4),
			});
			const backward = await post(user, { cursor: 0, changes: [a, b] });
			expect(backward.body.accepted).toEqual([refOf(a)]);
			expect(backward.body.ignored).toEqual([refOf(b)]);
			expect(backward.body.changes.find((c) => c.id.startsWith(other)).data.level.intensity).toBe(
				3
			);
		} finally {
			now.mockRestore();
		}
	});

	// Review round 2 of #127: a retry of a whole request, after another device's newer edit.
	async function retryAfterNewerEdit(user, t, now, changes) {
		now.mockReturnValue(t);
		const first = await post(user, { cursor: 0, changes });
		expect(first.status).toBe(200);
		// Device B pulls, and 70 s later makes a newer edit of the same record.
		now.mockReturnValue(t + 70_000);
		const b = shared.createClock("bbbbbbbbbbbbbbbb", () => t + 70_000);
		for (const c of first.body.changes) b.receive(c.hlc);
		const y = entryChange(day(0), TARGET, b.tick(), { level: entryLevel(9) });
		expect((await post(user, { cursor: 0, changes: [y] })).body.accepted).toEqual([refOf(y)]);
		// A's answer was lost: it sends the same request again.
		now.mockReturnValue(t + 80_000);
		const retry = await post(user, { cursor: 0, changes });
		expect(retry.body.accepted).toEqual([]);
		expect(retry.body.ignored).toEqual(changes.map(refOf));
		expect(retry.body.changes).toEqual([
			expect.objectContaining({
				hlc: y.hlc,
				data: expect.objectContaining({ level: entryLevel(9) }),
			}),
		]);
	}

	it("a retried request whose older clamped edit was dropped in favour of a newer one leaves a newer edit alone", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			const x2 = entryChange(day(0), TARGET, stampAt(t + 3_600_005, 0, FAST), {
				level: entryLevel(2),
			});
			const x1 = entryChange(day(0), TARGET, stampAt(t + 3_600_000, 3, FAST), {
				level: entryLevel(1),
			});
			await retryAfterNewerEdit(user, t, now, [x2, x1]);
		} finally {
			now.mockRestore();
		}
	});

	it("a retried request with 21 clamped edits of one record leaves a newer edit alone", async () => {
		const user = await registerUser();
		const t = Date.now();
		const now = vi.spyOn(Date, "now");
		try {
			const edits = Array.from({ length: 21 }, (_, i) =>
				entryChange(day(0), TARGET, stampAt(t + 3_600_000 + i, 0, FAST), {
					level: entryLevel(i % 10),
				})
			);
			await retryAfterNewerEdit(user, t, now, edits);
		} finally {
			now.mockRestore();
		}
	});

	// #223: what a record remembers of clamped stamps is bounded, without the retry error coming back.
	describe("#223: the memory of clamped stamps", () => {
		const nodeNo = (i) => i.toString(16).padStart(16, "0");
		const memory = async () => (await raw("entries").findOne({}))?.clamped;
		const fastEdit = (t, node, ahead = 3_600_000) =>
			entryChange(day(0), TARGET, stampAt(t + ahead, 0, node), { level: entryLevel(1) });

		it("a clamped stamp is forgotten once the record's own stamp has passed it, and its retry still loses", async () => {
			const user = await registerUser();
			const t = Date.now();
			const now = vi.spyOn(Date, "now");
			try {
				now.mockReturnValue(t);
				const x = fastEdit(t, FAST);
				await pushOnly(user, [x]);
				expect(await memory()).toEqual({ [FAST]: x.hlc });

				// Two hours later the fast clock's stamp is in the past, and another device edits
				const later = t + 7_200_000;
				now.mockReturnValue(later);
				const y = entryChange(day(0), TARGET, stampAt(later, 0, "bbbbbbbbbbbbbbbb"), {
					level: entryLevel(2),
				});
				await pushOnly(user, [y]);
				expect(await memory()).toBeUndefined();

				const retry = await post(user, { cursor: 0, changes: [x] });
				expect(retry.body.ignored).toEqual([refOf(x)]);
				expect(retry.body.changes).toEqual([expect.objectContaining({ hlc: y.hlc })]);
			} finally {
				now.mockRestore();
			}
		});

		it("holds at most 32 devices, and a full memory still recognises the newest device's retry", async () => {
			const user = await registerUser();
			const t = Date.now();
			const now = vi.spyOn(Date, "now");
			try {
				now.mockReturnValue(t);
				// 40 devices, each further ahead than the one before, in one request
				await pushOnly(
					user,
					Array.from({ length: 40 }, (_, i) => fastEdit(t, nodeNo(i), 7_200_000 + i))
				);
				const full = await memory();
				expect(Object.keys(full).sort()).toEqual(
					Array.from({ length: 32 }, (_, i) => nodeNo(i + 8))
				);

				// A device whose clock is less far ahead than all of those is remembered too: its retry must lose
				now.mockReturnValue(t + 1000);
				const x = fastEdit(t, FAST);
				expect((await post(user, { cursor: 0, changes: [x] })).body.accepted).toEqual([refOf(x)]);
				const after = await memory();
				expect(Object.keys(after)).toHaveLength(32);
				expect(after[FAST]).toBe(x.hlc);

				now.mockReturnValue(t + 80_000);
				const y = entryChange(day(0), TARGET, stampAt(t + 80_000, 0, "bbbbbbbbbbbbbbbb"), {
					level: entryLevel(2),
				});
				expect((await post(user, { cursor: 0, changes: [y] })).body.accepted).toEqual([refOf(y)]);
				now.mockReturnValue(t + 90_000);
				const retry = await post(user, { cursor: 0, changes: [x] });
				expect(retry.body.ignored).toEqual([refOf(x)]);
				expect(retry.body.changes).toEqual([expect.objectContaining({ hlc: y.hlc })]);
			} finally {
				now.mockRestore();
			}
		});

		it("a deleted record keeps the memory, so a retry can't bring it back", async () => {
			const user = await registerUser();
			const t = Date.now();
			const now = vi.spyOn(Date, "now");
			try {
				now.mockReturnValue(t);
				const x = fastEdit(t, FAST);
				await pushOnly(user, [x]);
				now.mockReturnValue(t + 70_000);
				const gone = {
					type: "entry",
					id: x.id,
					hlc: stampAt(t + 70_000, 0, "bbbbbbbbbbbbbbbb"),
					deleted: true,
				};
				await pushOnly(user, [gone]);
				expect(await memory()).toEqual({ [FAST]: x.hlc });
				now.mockReturnValue(t + 80_000);
				const retry = await post(user, { cursor: 0, changes: [x] });
				expect(retry.body.ignored).toEqual([refOf(x)]);
				expect(retry.body.changes).toEqual([expect.objectContaining({ deleted: true })]);
			} finally {
				now.mockRestore();
			}
		});
	});
});
