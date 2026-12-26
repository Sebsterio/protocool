// M4 step 10 (#96), the pull half of one sync: pulling until `more` is false, storing the cursor, and applying pulled
// changes with last-write-wins, a pending local change first, tombstones kept, and every pulled stamp merged into the
// clock. See push.test.ts for the service's API. The server's answers are scripted (support/fake-sync-server.ts); which
// changes the real server sends is tested in test/api/sync.test.js.
import { db } from "@/data/db.ts";
import { holdGeneration, readDevice, watchDevice } from "@/data/device.ts";
import type { SeenDevice } from "@/data/device.ts";
import { readEntry } from "@/data/entries.ts";
import { partsOf } from "@/data/entry-utils.ts";
import { countPending, getClock, getCursor, getNode, setCursor } from "@/data/meta.ts";
import { deleteTargetFrom } from "@/data/protocol-edits.ts";
import {
	deleteProtocol,
	getCurrentProtocol,
	getProtocol,
	listSavedProtocols,
} from "@/data/protocols.ts";
import { recoverUnsaved } from "@/data/recover-edits.ts";
import { keepUnsaved, newUnsavedKey } from "@/data/unsaved-edits.ts";
import { syncNow } from "@/sync/sync-service.ts";
import { PulledChange, clampHlc, parseHlc } from "@app/shared";
import type { Hlc, SyncRequest, SyncResponse } from "@app/shared";
import { liveQuery } from "dexie";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { flushIo } from "../support/async.ts";
import {
	ID_A,
	ID_B,
	ID_C,
	TARGET_X,
	TARGET_Y,
	entryData,
	protocolData,
	remoteStamp,
	shiftStamp,
	target,
} from "../support/builders.ts";
import { restoreEntry, saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();

const live = (rev: number, id: string, name: string, hlc: Hlc): PulledChange => ({
	type: "protocol",
	id,
	hlc,
	deleted: false,
	data: protocolData(name),
	rev,
});
const gone = (rev: number, id: string, hlc: Hlc): PulledChange => ({
	type: "protocol",
	id,
	hlc,
	deleted: true,
	rev,
});

const DAY = "2026-12-04";

/** Starts the service on a server that answers the first pull with these changes, then has nothing new. */
async function syncFirstPull(changes: PulledChange[], cursor: number) {
	fake.pull(0, page(changes, cursor));
	fake.nothingNewAfter(cursor);
	harness.start();
	await syncNow();
}

/** Saves a protocol, syncs it as revision 1, and returns its stamp. The next pull is from cursor 1. */
async function syncedProtocol(id: string, name: string): Promise<Hlc> {
	await saveProtocol(id, protocolData(name));
	fake.push(0, storedFrom(1));
	fake.nothingNewAfter(1);
	harness.start();
	await syncNow();
	return (await db.protocols.get(id))!.hlc;
}

/** One more sync, whose pull answers with this change as revision 2. */
async function syncPulling(change: PulledChange) {
	fake.pull(1, page([change], 2));
	await syncNow();
	expect(await getCursor()).toBe(2); // the answer was applied, whatever became of the change
}

describe("pulling", () => {
	it("asks again with no changes until `more` is false, each time from the cursor it was given", async () => {
		const ids = [
			ID_A,
			ID_B,
			ID_C,
			"44444444-4444-4444-8444-444444444444",
			"55555555-5555-4555-8555-555555555555",
		];
		const changes = ids.map((id, i) => live(i + 1, id, `P${i}`, remoteStamp(0, i)));
		fake.pull(0, page(changes.slice(0, 2), 2, true));
		fake.pull(2, page(changes.slice(2, 4), 4, true));
		fake.pull(4, page(changes.slice(4), 5));
		fake.nothingNewAfter(5);
		harness.start();
		await syncNow();
		// The run on start, and the one syncNow queued
		expect(fake.requests).toEqual([0, 2, 4, 5].map((cursor) => ({ cursor, changes: [] })));
		expect(await getCursor()).toBe(5);
		expect((await listSavedProtocols()).map((p) => p.name).sort()).toEqual([
			"P0",
			"P1",
			"P2",
			"P3",
			"P4",
		]);
	});

	it("stores the cursor of the last response", async () => {
		await syncFirstPull(
			// Revisions have gaps, so the cursor isn't the number of changes
			[live(4, ID_A, "A", remoteStamp()), live(9, ID_B, "B", remoteStamp())],
			9
		);
		expect(await getCursor()).toBe(9);
		expect(fake.requests.map((r) => r.cursor)).toEqual([0, 9]); // the next sync starts from it
	});

	it("ADR 0020: accepts a LOWER cursor than the one it sent (the server started over) and goes on from there", async () => {
		await setCursor(50);
		const changes = [ID_A, ID_B, ID_C].map((id, i) => live(i + 1, id, `P${i}`, remoteStamp(0, i)));
		fake.pull(50, page(changes.slice(0, 2), 2, true));
		fake.pull(2, page(changes.slice(2), 3));
		fake.nothingNewAfter(3);
		harness.start();
		await syncNow();
		expect(await getCursor()).toBe(3);
		expect(await db.protocols.count()).toBe(3);
	});

	it("ADR 0020: applies the changes that come back with a push, and pulls on from the cursor it gave", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		const stamp = (await db.protocols.get(ID_A))!.hlc;
		fake.push(0, (request) => {
			const answer = storedFrom(7)(request);
			return {
				...answer,
				changes: [live(6, ID_B, "From another device", remoteStamp()), ...answer.changes],
			};
		});
		fake.nothingNewAfter(7);
		harness.start();
		await syncNow();
		expect(await getProtocol(ID_B)).toMatchObject({ name: "From another device" });
		expect(await getCursor()).toBe(7);
		expect(await db.outbox.count()).toBe(0);
		// The client's own change, which comes back too, changed nothing
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: stamp, data: protocolData("A") });
	});
});

describe("applying a pulled change: last write wins by stamp", () => {
	it("a new record is written as pulled", async () => {
		const hlc = remoteStamp();
		await syncFirstPull([live(1, ID_A, "From the server", hlc)], 1);
		expect(await db.protocols.get(ID_A)).toEqual({
			id: ID_A,
			hlc,
			deleted: false,
			data: protocolData("From the server"),
		});
		expect(await db.outbox.count()).toBe(0); // pulled data is not sent back
	});

	// The stamps are written out, so the order they must sort in doesn't come from the code under test.
	it.each([
		["a later wall time", "001796358870124:00000:0000000000000001", "Pulled"],
		["an earlier wall time", "001796358870122:99999:ffffffffffffffff", "Stored"],
		["the same time and a higher counter", "001796358870123:00003:0000000000000001", "Pulled"],
		["the same time and a lower counter", "001796358870123:00001:ffffffffffffffff", "Stored"],
		[
			"the same time and counter, a higher node",
			"001796358870123:00002:9f3c1a7be2d04c56",
			"Pulled",
		],
		["the same time and counter, a lower node", "001796358870123:00002:9f3c1a7be2d04c54", "Stored"],
		["the same stamp", "001796358870123:00002:9f3c1a7be2d04c55", "Stored"],
	])("ADR 0020: a pulled change with %s: %s leaves %s", async (_name, incoming, kept) => {
		const stored = "001796358870123:00002:9f3c1a7be2d04c55";
		fake.pull(0, page([live(1, ID_A, "Stored", stored)], 1, true));
		fake.pull(1, page([live(2, ID_A, "Pulled", incoming)], 2));
		fake.nothingNewAfter(2);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: kept === "Pulled" ? incoming : stored,
			data: protocolData(kept),
		});
	});

	it("an older pulled change doesn't overwrite the local record", async () => {
		const local = await syncedProtocol(ID_A, "Local");
		await syncPulling(live(2, ID_A, "Older", shiftStamp(local, -5000)));
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: local, data: protocolData("Local") });
	});

	it("a pulled change with the same stamp changes nothing", async () => {
		const local = await syncedProtocol(ID_A, "Local");
		await syncPulling(live(2, ID_A, "Same stamp, other data", local));
		expect((await db.protocols.get(ID_A))?.data?.name).toBe("Local");
	});

	it("a newer pulled change overwrites it", async () => {
		const local = await syncedProtocol(ID_A, "Local");
		const newer = shiftStamp(local, 5000);
		await syncPulling(live(2, ID_A, "Newer", newer));
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer,
			deleted: false,
			data: protocolData("Newer"),
		});
		expect(await db.outbox.count()).toBe(0);
	});

	it("a pending local change wins over an older pulled one (and stays queued)", async () => {
		await syncFirstPull([], 0);
		let local: Hlc | undefined;
		fake.pull(0, async () => {
			await saveProtocol(ID_A, protocolData("Local edit")); // while the pull is out
			local = (await db.protocols.get(ID_A))!.hlc;
			return page([live(1, ID_A, "Older", shiftStamp(local, -5000))], 1);
		});
		await syncNow();
		expect(await getCursor()).toBe(1);
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: local,
			data: protocolData("Local edit"),
		});
		expect((await db.outbox.get(`protocol:${ID_A}`))?.hlc).toBe(local);
	});

	it("a pulled change newer than a pending local one replaces the record", async () => {
		await syncFirstPull([], 0);
		let newer: Hlc | undefined;
		fake.pull(0, async () => {
			await saveProtocol(ID_A, protocolData("Local edit"));
			newer = shiftStamp((await db.protocols.get(ID_A))!.hlc, 5000);
			return page([live(1, ID_A, "Newer", newer)], 1);
		});
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer,
			data: protocolData("Newer"),
		});
	});

	it("a pulled tombstone deletes the record, keeping the tombstone and no data", async () => {
		const local = await syncedProtocol(ID_A, "Local");
		const stamp = shiftStamp(local, 5000);
		await syncPulling(gone(2, ID_A, stamp));
		const record = (await db.protocols.get(ID_A))!;
		expect(record).toMatchObject({ hlc: stamp, deleted: true });
		expect(record.data).toBeUndefined();
		expect(await listSavedProtocols()).toEqual([]);
	});

	it("an older pulled tombstone does not delete a newer local record", async () => {
		const local = await syncedProtocol(ID_A, "Local");
		await syncPulling(gone(2, ID_A, shiftStamp(local, -5000)));
		expect(await db.protocols.get(ID_A)).toMatchObject({
			deleted: false,
			data: protocolData("Local"),
		});
	});

	it("a pulled tombstone for a record never seen is kept, so an older change can't bring it back", async () => {
		const stamp = remoteStamp(0);
		await syncFirstPull([gone(1, ID_A, stamp)], 1);
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: stamp, deleted: true });
		await syncPulling(live(2, ID_A, "Older", shiftStamp(stamp, -1000)));
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: stamp, deleted: true });
	});

	it("pulled entries get their date and targetId, also as a tombstone (a UUID target id contains hyphens)", async () => {
		const data = entryData("2026-12-04", TARGET_X);
		const liveId = `2026-12-04:${TARGET_X}`;
		const goneId = `2026-12-03:${TARGET_Y}`;
		await syncFirstPull(
			[
				{ type: "entry", id: liveId, hlc: remoteStamp(), deleted: false, data, rev: 1 },
				{ type: "entry", id: goneId, hlc: remoteStamp(0, 1), deleted: true, rev: 2 },
			],
			2
		);
		expect(await db.entries.get(liveId)).toMatchObject({
			date: "2026-12-04",
			targetId: TARGET_X,
			deleted: false,
			data,
		});
		const tombstone = (await db.entries.get(goneId))!;
		expect(tombstone).toMatchObject({ date: "2026-12-03", targetId: TARGET_Y, deleted: true });
		expect(tombstone.data).toBeUndefined();
		expect(await db.entries.where("[targetId+date]").equals([TARGET_X, "2026-12-04"]).count()).toBe(
			1
		);
	});

	it("ADR 0039: a pulled archived target is stored, and a pulled deletion removes it", async () => {
		const hlc = remoteStamp();
		const data = { target: target(TARGET_X), protocolId: ID_A, protocolName: "Alpha" };
		const change = { type: "archivedTarget" as const, id: TARGET_X };
		await syncFirstPull([{ ...change, hlc, deleted: false, data, rev: 1 }], 1);
		expect(await db.archivedTargets.get(TARGET_X)).toEqual({
			id: TARGET_X,
			hlc,
			deleted: false,
			data,
		});
		const later = shiftStamp(hlc, 5000);
		await syncPulling({ ...change, hlc: later, deleted: true, rev: 2 });
		expect(await db.archivedTargets.get(TARGET_X)).toEqual({
			id: TARGET_X,
			hlc: later,
			deleted: true,
		});
	});

	it("a pulled settings record switches the current protocol", async () => {
		await syncFirstPull(
			[
				live(1, ID_A, "Alpha", remoteStamp()),
				{
					type: "settings",
					id: "settings",
					hlc: remoteStamp(0, 1),
					deleted: false,
					data: { currentProtocolId: ID_A },
					rev: 2,
				},
			],
			2
		);
		expect((await getCurrentProtocol())?.id).toBe(ID_A);
	});

	it("M-17: #135: the app's own entry coming back, also with a clamped stamp, is no change", async () => {
		const mine = entryData(DAY, TARGET_X, { notes: "mine" });
		await saveEntry(DAY, TARGET_X, mine);
		const { stamp } = await readEntry(DAY, TARGET_X);
		// The server stores a stamp from a fast clock as an earlier one, and names the sent one in `accepted`
		fake.push(0, (request) => {
			const answer = storedFrom(1)(request);
			const changes = answer.changes.map((c) => ({
				...c,
				hlc: clampHlc(c.hlc, Date.now() - 3_600_000),
			}));
			expect(changes[0]?.hlc).not.toBe(stamp?.hlc);
			return { ...answer, changes };
		});
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();

		expect(await countPending()).toBe(0); // marked as sent
		expect(await readEntry(DAY, TARGET_X)).toEqual({ entry: mine, stamp });
		expect(await restoreEntry(DAY, TARGET_X, null, stamp)).toMatchObject({ status: "written" });
	});

	describe("#438: this device's clock was ahead for one edit", () => {
		const DAYS = 30 * 86_400_000;
		const right = Date.now();
		const setTime = (time: number) => vi.setSystemTime(time);
		beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
		afterEach(() => vi.useRealTimers());
		const wallOf = async () => parseHlc((await db.protocols.get(ID_A))!.hlc).wall;
		/** The server stores what it gets under its own time, plus a minute. */
		const storedCut = (request: SyncRequest): SyncResponse => {
			const answer = storedFrom(1)(request);
			const cut = (change: PulledChange) => ({ ...change, hlc: clampHlc(change.hlc, right) });
			return { ...answer, changes: answer.changes.map(cut) };
		};
		/** The edit with the wrong clock, which is right again by the time of the sync. */
		const editAhead = async () => {
			setTime(right + DAYS);
			await saveProtocol(ID_A, protocolData("Ahead"));
			setTime(right);
		};

		it("M-26: a later edit from another device wins over the next one from here", async () => {
			await editAhead();
			fake.push(0, storedCut);
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();

			setTime(right + 3_600_000);
			await saveProtocol(ID_A, protocolData("Offline"));
			expect(await wallOf()).toBe(right + 3_600_000);
			const theirs = live(2, ID_A, "Theirs", remoteStamp(0, 0, right + 7_200_000));
			fake.push(1, ({ changes }) => ({
				accepted: [],
				ignored: changes.map(({ type, id, hlc }) => ({ type, id, hlc })),
				changes: [theirs],
				cursor: 2,
				more: false,
			}));
			fake.nothingNewAfter(2);
			await syncNow();
			expect(await getProtocol(ID_A)).toMatchObject({ name: "Theirs" });
		});

		it("ADR 0020: it goes on as a new node, whose stamps are later than all stored ones; the data stays the same", async () => {
			await editAhead();
			const [node, device] = [await getNode(), await readDevice()];
			fake.push(0, storedCut);
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			expect(await getNode()).not.toBe(node);
			expect(await readDevice()).toEqual(device); // open editors and other tabs go on (#222)
			const stored = (await db.protocols.get(ID_A))!.hlc;
			await saveProtocol(ID_A, protocolData("At once"));
			const next = (await db.protocols.get(ID_A))!.hlc;
			expect(next > stored).toBe(true);
			expect(parseHlc(next).node).toBe(await getNode());
			fake.push(1, storedFrom(2));
			fake.nothingNewAfter(2);
			await syncNow();
		});

		it("#222: what is open goes on: tabs see the same data, and can write and recover edits", async () => {
			const cell = entryData(DAY, TARGET_X, { notes: "before" });
			setTime(right + DAYS);
			await saveProtocol(ID_A, protocolData());
			await saveEntry(DAY, TARGET_X, cell);
			setTime(right);
			const { generation } = await readDevice();
			holdGeneration(generation);
			onTestFinished(() => holdGeneration(undefined));
			const seen: SeenDevice[] = [];
			onTestFinished(watchDevice((device) => seen.push(device), vi.fn()));
			localStorage.clear();
			keepUnsaved(newUnsavedKey(), {
				date: DAY,
				targetId: TARGET_X,
				generation,
				at: right,
				edits: { notes: "typed" },
				expected: [partsOf(cell)],
			});
			fake.push(0, storedCut);
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(await getNode()).not.toBe(generation); // it was set back

			fake.push(2, storedFrom(3));
			fake.nothingNewAfter(3);
			await saveProtocol(ID_B, protocolData("Goes on"));
			await syncNow();
			await flushIo();
			expect(new Set(seen.map((device) => device.generation))).toEqual(new Set([generation]));

			fake.push(3, storedFrom(4));
			fake.nothingNewAfter(4);
			await recoverUnsaved();
			expect((await readEntry(DAY, TARGET_X)).entry).toMatchObject({ notes: "typed" });
			await syncNow();
		});

		it("ADR 0020: isn't set back while more is to come", async () => {
			await editAhead();
			const node = await getNode();
			fake.push(0, (request) => ({ ...storedCut(request), more: true }));
			fake.pull(1, async () => {
				expect(await getNode()).toBe(node);
				return page([], 1);
			});
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			expect(await getNode()).not.toBe(node);
		});

		it("ADR 0020: isn't set back while a change is unsent", async () => {
			await editAhead();
			const node = await getNode();
			fake.push(0, async (request) => {
				await saveProtocol(ID_B, protocolData("During the push"));
				return storedCut(request);
			});
			fake.pull(1, async () => {
				expect(await getNode()).toBe(node);
				return page([], 1);
			});
			fake.push(1, async (request) => {
				expect(await getNode()).toBe(node);
				return storedCut(request);
			});
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			expect(await getNode()).not.toBe(node);
		});

		it("ADR 0020: isn't set back while the server refuses an earlier change, which stays unsent", async () => {
			fake.nothingNewAfter(0);
			harness.start(); // first, because a start sends refused changes again
			await syncNow();
			await saveProtocol(ID_B, protocolData("Refused"));
			await db.outbox.toCollection().modify({ rejected: 1 });
			await editAhead();
			const node = await getNode();
			fake.push(0, storedCut);
			fake.nothingNewAfter(1);
			await syncNow();
			expect(await countPending()).toBe(1);
			expect(await getNode()).toBe(node);
		});

		it.each([
			["protocol", ID_B],
			["entry", `${DAY}:${TARGET_X}`],
			["settings", "settings"],
			["archivedTarget", TARGET_X],
		] as const)("ADR 0020: goes back to the newest record, also a %s", async (type, id) => {
			await editAhead();
			const hlc = remoteStamp(0, 0, right + 3_600_000);
			fake.push(0, (request) => {
				const answer = storedCut(request);
				const newest = PulledChange.parse({ type, id, hlc, deleted: true, rev: 2 });
				return { ...answer, changes: [...answer.changes, newest], cursor: 2 };
			});
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(await getClock()).toBe(hlc);
		});

		it("ADR 0020: a device whose time is behind keeps its clock and node", async () => {
			setTime(right - DAYS);
			await saveProtocol(ID_A, protocolData("Mine"));
			const node = await getNode();
			fake.push(0, (request) => {
				const answer = storedCut(request);
				const theirs = live(2, ID_B, "Theirs", remoteStamp(0, 0, right));
				return { ...answer, changes: [...answer.changes, theirs], cursor: 2 };
			});
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(parseHlc((await getClock())!).wall).toBe(right);
			expect(await getNode()).toBe(node);
		});

		it("ADR 0020: a clock that is still ahead isn't set back", async () => {
			setTime(right + DAYS);
			await saveProtocol(ID_A, protocolData("Ahead"));
			const node = await getNode();
			fake.push(0, storedCut);
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			expect(await getNode()).toBe(node);
		});
	});

	describe("#135: this device's clock is 5 minutes fast", () => {
		const FAST = 300_000;
		/** What the server stores for a pushed change: its stamp cut to at most 60 s ahead. */
		const cut = (change: PulledChange): PulledChange => ({
			...change,
			hlc: clampHlc(change.hlc, Date.now() - FAST),
		});
		const storedCut =
			(firstRev: number) =>
			(request: SyncRequest): SyncResponse => {
				const answer = storedFrom(firstRev)(request);
				return { ...answer, changes: answer.changes.map(cut) };
			};
		/** Another device's change, made 2 minutes later by the right time: earlier than this device's own stamp. */
		const theirs = (rev: number) =>
			live(rev, ID_A, "Theirs", remoteStamp(120_000, 0, Date.now() - FAST));

		it("ADR 0020: a later edit from another device replaces the synced one", async () => {
			await saveProtocol(ID_A, protocolData("Mine"));
			const mine = (await db.protocols.get(ID_A))!.hlc;
			fake.push(0, storedCut(1));
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			const change = theirs(2);
			expect(change.hlc < mine).toBe(true);
			await syncPulling(change);
			expect(await getProtocol(ID_A)).toMatchObject({ name: "Theirs" });
			// The next local edit is still newer than both
			await saveProtocol(ID_A, protocolData("Mine again"));
			expect((await db.protocols.get(ID_A))!.hlc > mine).toBe(true);
			fake.push(2, storedCut(3));
			fake.nothingNewAfter(3);
			await syncNow();
		});

		it("the other edit wins too when it reaches the server before this device has pulled its own back", async () => {
			await saveProtocol(ID_A, protocolData("Mine"));
			fake.push(0, (request) => ({
				...storedFrom(1)(request),
				changes: [],
				cursor: 0,
				more: true,
			}));
			fake.pull(0, page([theirs(2)], 2));
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(await getProtocol(ID_A)).toMatchObject({ name: "Theirs" });
		});

		it("a change that the server ignored gives way to the stored record", async () => {
			await saveProtocol(ID_A, protocolData("Mine"));
			fake.push(0, (request) => ({
				accepted: [],
				ignored: storedFrom(1)(request).accepted,
				...{ changes: [theirs(2)], cursor: 2, more: false },
			}));
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(await getProtocol(ID_A)).toMatchObject({ name: "Theirs" });
		});

		it("an edit made while the push was out is kept and sent", async () => {
			await saveProtocol(ID_A, protocolData("Mine"));
			fake.push(0, async (request) => {
				await saveProtocol(ID_A, protocolData("Newer"));
				return storedCut(1)(request);
			});
			fake.pull(1, page([], 1));
			fake.push(1, storedCut(2));
			fake.nothingNewAfter(2);
			harness.start();
			await syncNow();
			expect(await getProtocol(ID_A)).toMatchObject({ name: "Newer" });
			expect(fake.pushes()).toMatchObject([
				{ changes: [{ data: { name: "Mine" } }] },
				{ changes: [{ data: { name: "Newer" } }] },
			]);
		});

		it("M-17: another device's entry that won is a change", async () => {
			const mine = entryData(DAY, TARGET_X, { notes: "mine" });
			await saveEntry(DAY, TARGET_X, mine);
			const { stamp } = await readEntry(DAY, TARGET_X);
			fake.push(0, (request) => ({
				...storedFrom(2)(request),
				changes: [
					{
						type: "entry",
						id: `${DAY}:${TARGET_X}`,
						hlc: theirs(3).hlc,
						deleted: false,
						data: entryData(DAY, TARGET_X, { notes: "theirs" }),
						rev: 3,
					},
				],
				cursor: 3,
			}));
			fake.nothingNewAfter(3);
			harness.start();
			await syncNow();
			expect(await restoreEntry(DAY, TARGET_X, null, stamp)).toMatchObject({ status: "changed" });
		});

		it("M-17: its own entry coming back on a later page is no change, and another device's edit is", async () => {
			const mine = entryData(DAY, TARGET_X, { notes: "mine" });
			await saveEntry(DAY, TARGET_X, mine);
			const { stamp } = await readEntry(DAY, TARGET_X);
			let own: PulledChange[] = [];
			fake.push(0, (request) => {
				own = storedCut(1)(request).changes;
				return { ...storedFrom(1)(request), changes: [], cursor: 0, more: true };
			});
			fake.pull(0, () => page(own, 1));
			fake.nothingNewAfter(1);
			harness.start();
			await syncNow();
			expect((await db.entries.get(`${DAY}:${TARGET_X}`))?.hlc).toBe(own[0]?.hlc);
			expect(await readEntry(DAY, TARGET_X)).toEqual({ entry: mine, stamp });

			await syncPulling({
				type: "entry",
				id: `${DAY}:${TARGET_X}`,
				hlc: theirs(2).hlc,
				deleted: false,
				data: entryData(DAY, TARGET_X, { notes: "theirs" }),
				rev: 2,
			});
			expect(await restoreEntry(DAY, TARGET_X, null, stamp)).toMatchObject({ status: "changed" });
		});
	});

	it("#135: a page read before the push, in another tab, doesn't bring the older version back", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		const mine = (await db.protocols.get(ID_A))!.hlc;
		// The record comes on a later page, after cursor 5
		fake.push(0, (request) => ({ ...storedFrom(9)(request), changes: [], cursor: 5, more: true }));
		// Another tab's page, as applied here: the revision is from before the push
		fake.pull(5, page([live(3, ID_A, "Older", shiftStamp(mine, -5000))], 3, true));
		fake.pull(3, page([live(9, ID_A, "Mine", mine)], 9));
		fake.nothingNewAfter(9);
		const shown: (string | undefined)[] = [];
		const watch = liveQuery(() => db.protocols.get(ID_A)).subscribe((row) =>
			shown.push(row?.data?.name)
		);
		harness.start();
		await syncNow();
		watch.unsubscribe();
		expect(new Set(shown)).toEqual(new Set(["Mine"]));
		expect(await db.protocols.get(ID_A)).toEqual({
			id: ID_A,
			hlc: mine,
			deleted: false,
			data: protocolData("Mine"),
		});
	});

	it("#135: an answer that comes after another tab's for the same change doesn't bring this device's version back", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		const mine = (await db.protocols.get(ID_A))!.hlc;
		const theirs = shiftStamp(mine, -1000);
		fake.push(0, async (request) => {
			// The other tab's answer: another device's version won
			await db.outbox.clear();
			await db.protocols.put({
				id: ID_A,
				hlc: theirs,
				deleted: false,
				data: protocolData("Theirs"),
			});
			const answer = storedFrom(1)(request);
			const cut = clampHlc(mine, parseHlc(mine).wall - 120_000);
			return { ...answer, changes: answer.changes.map((change) => ({ ...change, hlc: cut })) };
		});
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: theirs,
			data: protocolData("Theirs"),
		});
	});

	it("#135: a server restored from a backup doesn't replace newer local data", async () => {
		await saveProtocol(ID_A, protocolData("Local"));
		const local = (await db.protocols.get(ID_A))!.hlc;
		// Ignored as a duplicate, and nothing comes back: the device has it already
		fake.push(0, (request) => ({
			accepted: [],
			ignored: storedFrom(1)(request).accepted,
			...{ changes: [], cursor: 7, more: false },
		}));
		fake.nothingNewAfter(7);
		harness.start();
		await syncNow();
		// Also when its revision is new: another device has pushed since the restore
		fake.pull(7, page([live(8, ID_A, "From the backup", shiftStamp(local, -5000))], 8));
		fake.nothingNewAfter(8);
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: local, data: protocolData("Local") });
	});

	it("M-17: an entry pulled from another device is a change", async () => {
		await saveEntry(DAY, TARGET_X, entryData(DAY, TARGET_X));
		const { stamp } = await readEntry(DAY, TARGET_X);
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		const theirs = entryData(DAY, TARGET_X, { notes: "theirs" });
		await syncPulling({
			type: "entry",
			id: `${DAY}:${TARGET_X}`,
			hlc: remoteStamp(1000),
			deleted: false,
			data: theirs,
			rev: 2,
		});

		expect(await restoreEntry(DAY, TARGET_X, null, stamp)).toMatchObject({
			status: "changed",
		});
		expect((await readEntry(DAY, TARGET_X)).entry).toEqual(theirs);
	});
});

describe("merging pulled stamps into the clock", () => {
	it("the next local stamp is newer than every pulled stamp, even one 30 s ahead of this device's clock", async () => {
		const ahead = remoteStamp(30_000, 5);
		await syncFirstPull(
			[
				live(1, ID_A, "From a device whose clock is ahead", ahead),
				live(2, ID_B, "Older one", remoteStamp(-60_000)),
			],
			2
		);
		expect((await getClock())! > ahead).toBe(true);
		await saveProtocol(ID_C, protocolData("Mine"));
		const mine = (await db.protocols.get(ID_C))!.hlc;
		expect(mine > ahead).toBe(true);
		expect(parseHlc(mine).node).not.toBe(parseHlc(ahead).node);
	});
});

describe("P-35: entries deleted with their protocol or target, when another device sends changes", () => {
	const KNOWN = "2026-12-04";
	const UNSEEN = "2026-12-05";
	const knownId = `${KNOWN}:${TARGET_X}`;
	const deletions = {
		"a protocol": () => deleteProtocol(ID_A, db, { deleteData: true }),
		"a target": () => deleteTargetFrom(ID_A, TARGET_X, db, { deleteData: true }),
	};

	/** Deletes the data with its protocol or target and syncs that; returns the entry's tombstone stamp and the cursor. */
	async function deleteAndSync(remove: () => Promise<void>) {
		await saveProtocol(ID_A, protocolData("A", [target(TARGET_X), target(TARGET_Y, "Back")]));
		await saveEntry(KNOWN, TARGET_X, entryData(KNOWN, TARGET_X));
		await remove();
		const tombstone = (await db.entries.get(knownId))!;
		expect(tombstone.deleted).toBe(true);
		const cursor = await db.outbox.count();
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(cursor);
		harness.start();
		await syncNow();
		expect(await getCursor()).toBe(cursor);
		return { stamp: tombstone.hlc, cursor };
	}

	const pulledEntry = (rev: number, date: string, hlc: Hlc, notes: string): PulledChange => ({
		type: "entry",
		id: `${date}:${TARGET_X}`,
		hlc,
		deleted: false,
		data: entryData(date, TARGET_X, { notes }),
		rev,
	});

	it.each(Object.entries(deletions))(
		"keeps an entry this device never saw, and lets a newer change win for one it knew, after deleting %s",
		async (_name, remove) => {
			const { stamp, cursor } = await deleteAndSync(remove);
			fake.pull(
				cursor,
				page(
					[
						pulledEntry(cursor + 1, UNSEEN, shiftStamp(stamp, -1000), "unseen"),
						pulledEntry(cursor + 2, KNOWN, shiftStamp(stamp, 1000), "newer"),
					],
					cursor + 2
				)
			);
			fake.nothingNewAfter(cursor + 2);
			await syncNow();
			expect((await readEntry(UNSEEN, TARGET_X)).entry?.notes).toBe("unseen");
			expect((await readEntry(KNOWN, TARGET_X)).entry?.notes).toBe("newer");
		}
	);

	it.each(Object.entries(deletions))(
		"lets the deletion win over an older change to an entry it knew, after deleting %s",
		async (_name, remove) => {
			const { stamp, cursor } = await deleteAndSync(remove);
			fake.pull(
				cursor,
				page([pulledEntry(cursor + 1, KNOWN, shiftStamp(stamp, -1000), "older")], cursor + 1)
			);
			fake.nothingNewAfter(cursor + 1);
			await syncNow();
			expect(await getCursor()).toBe(cursor + 1);
			expect(await db.entries.get(knownId)).toMatchObject({ hlc: stamp, deleted: true });
			expect((await readEntry(KNOWN, TARGET_X)).entry).toBeUndefined();
		}
	);
});
