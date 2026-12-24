// M4 step 10 (#96), the push half of one sync: the outbox goes to POST /api/sync in batches, and an entry leaves the
// outbox only when the server named it and it wasn't edited meanwhile.
//
// Contract these tests fix: @/sync/sync-service.ts
//   startSync({ userId: () => string | null, onUnauthorized?: () => void, debounceMs = 2000, intervalMs = 60_000 }): () => void
//       starts the service and returns stop(); runs a sync at once (see service.test.ts for the triggers). The two
//       time options exist so tests need no fake timers.
//   syncNow(): Promise<void>
//       runs one sync, or, if one is running, queues one more run (any number of calls meanwhile share that one run);
//       resolves when a run that started after the call has finished. Never rejects: failures set the status.
//       Without a started service it resolves and does nothing.
//   startSync also sets the data layer's `setAfterWrite` callback, which makes the debounced request after a write
//   getSyncStatus(): "idle" | "syncing" | "error"
//   useSyncStatus(): { status, pending }   hook over the two values above and the outbox size
// The service talks to the API through `call(sync, { body: { cursor, changes } })` (client/src/api/call.ts).
// The server's answers are scripted (support/fake-sync-server.ts): what it does with a push is tested in
// test/api/sync.test.js.
import { db } from "@/data/db.ts";
import { countPending } from "@/data/meta.ts";
import { deleteProtocol, getProtocol, setCurrentProtocol } from "@/data/protocols.ts";
import { syncNow } from "@/sync/sync-service.ts";
import { SYNC_LIMITS } from "@app/shared";
import { describe, expect, it } from "vitest";

import {
	ID_A,
	ID_B,
	ID_C,
	TARGET_X,
	days,
	entryData,
	protocolData,
	shiftStamp,
	target,
} from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
/** The `<type>:<id>` of every change sent, in order. */
const sent = () => fake.pushes().flatMap((r) => r.changes.map((c) => `${c.type}:${c.id}`));
const bigProtocol = (name: string, character: string) =>
	protocolData(
		name,
		Array.from({ length: 30 }, (_, i) =>
			target(crypto.randomUUID(), `Target ${i}`, { description: character.repeat(1000) })
		)
	);

describe("pushing the outbox", () => {
	it("ADR 0020: sends 101 changes in 2 requests: 100, then 1, the second with the cursor the first one gave", async () => {
		for (const date of days(101)) await saveEntry(date, TARGET_X, entryData(date, TARGET_X));
		fake.push(0, storedFrom(1));
		fake.push(100, storedFrom(101));
		fake.nothingNewAfter(101);
		harness.start();
		await syncNow();
		expect(fake.pushes().map((r) => r.changes.length)).toEqual([100, 1]);
		expect(sent().sort()).toEqual(days(101).map((date) => `entry:${date}:${TARGET_X}`));
		expect(await countPending()).toBe(0);
	});

	it("builds each change from the current record: { type, id, hlc, deleted, data? }, a tombstone without data", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await setCurrentProtocol(ID_A);
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await saveEntry("2026-12-03", TARGET_X, null);
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(4);
		harness.start();
		await syncNow();
		const changes = fake.pushes().flatMap((r) => r.changes);
		const protocol = (await db.protocols.get(ID_A))!;
		const entry = (await db.entries.get(`2026-12-04:${TARGET_X}`))!;
		const tombstone = (await db.entries.get(`2026-12-03:${TARGET_X}`))!;
		const settings = (await db.settings.get("settings"))!;
		expect(changes).toHaveLength(4);
		expect(changes).toContainEqual({
			type: "protocol",
			id: ID_A,
			hlc: protocol.hlc,
			deleted: false,
			data: protocolData("Mine"),
		});
		expect(changes).toContainEqual({
			type: "entry",
			id: `2026-12-04:${TARGET_X}`,
			hlc: entry.hlc,
			deleted: false,
			data: entryData("2026-12-04", TARGET_X),
		});
		expect(changes).toContainEqual({
			type: "entry",
			id: `2026-12-03:${TARGET_X}`,
			hlc: tombstone.hlc,
			deleted: true,
		});
		expect(changes).toContainEqual({
			type: "settings",
			id: "settings",
			hlc: settings.hlc,
			deleted: false,
			data: { currentProtocolId: ID_A },
		});
	});

	it("starts a new request before the serialized body passes pushMaxBytes (3 protocols of about 38 kB: 2, then 1)", async () => {
		const protocols = [0, 1, 2].map((i) => bigProtocol(`Big ${i}`, "a"));
		for (const p of protocols) expect(bytes(p)).toBeGreaterThan(30_000);
		for (const p of protocols) expect(bytes(p)).toBeLessThan(45_000);
		await saveProtocol(ID_A, protocols[0]!);
		await saveProtocol(ID_B, protocols[1]!);
		await saveProtocol(ID_C, protocols[2]!);
		fake.push(0, storedFrom(1));
		fake.push(2, storedFrom(3));
		fake.nothingNewAfter(3);
		harness.start();
		await syncNow();
		expect(fake.pushes().map((r) => r.changes.length)).toEqual([2, 1]);
		for (const [i, request] of fake.requests.entries()) {
			if (request.changes.length > 0) expect(fake.sizes[i]).toBeLessThan(SYNC_LIMITS.pushMaxBytes);
		}
		expect(sent()).toEqual([`protocol:${ID_A}`, `protocol:${ID_B}`, `protocol:${ID_C}`]);
		expect(await countPending()).toBe(0);
	});

	it("sends a change bigger than pushMaxBytes alone, in its own request, and still sends the rest", async () => {
		const huge = bigProtocol("Huge", "€"); // 3 bytes per character
		expect(bytes(huge)).toBeGreaterThan(SYNC_LIMITS.pushMaxBytes);
		await saveProtocol(ID_A, huge);
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		fake.push(0, storedFrom(1));
		fake.push(2, storedFrom(3));
		fake.nothingNewAfter(3);
		harness.start();
		await syncNow();
		expect(fake.pushes().map((r) => r.changes.map((c) => `${c.type}:${c.id}`))).toEqual([
			[`entry:2026-12-03:${TARGET_X}`, `entry:2026-12-04:${TARGET_X}`],
			[`protocol:${ID_A}`],
		]);
		expect(await countPending()).toBe(0);
	});
});

describe("clearing the outbox after the answer", () => {
	it("removes entries the server accepted and entries it ignored (a duplicate or an older stamp)", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		const a = (await db.protocols.get(ID_A))!.hlc;
		const b = (await db.protocols.get(ID_B))!.hlc;
		const newer = shiftStamp(b, 60_000);
		// The server holds a newer B as revision 1: it takes A as revision 2 and ignores B
		fake.push(0, {
			accepted: [{ type: "protocol", id: ID_A, hlc: a }],
			ignored: [{ type: "protocol", id: ID_B, hlc: b }],
			changes: [
				{
					type: "protocol",
					id: ID_B,
					hlc: newer,
					deleted: false,
					data: protocolData("Server B"),
					rev: 1,
				},
				{ type: "protocol", id: ID_A, hlc: a, deleted: false, data: protocolData("A"), rev: 2 },
			],
			cursor: 2,
			more: false,
		});
		fake.nothingNewAfter(2);
		harness.start();
		await syncNow();
		expect(await db.outbox.count()).toBe(0);
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: a, data: protocolData("A") });
		expect(await db.protocols.get(ID_B)).toMatchObject({
			hlc: newer,
			data: protocolData("Server B"),
		});
	});

	it("ADR 0020: a retried push: the server ignores the change it already has and sends it back, and the entry is cleared", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		const a = (await db.protocols.get(ID_A))!.hlc;
		fake.push(0, {
			accepted: [],
			ignored: [{ type: "protocol", id: ID_A, hlc: a }],
			changes: [
				{ type: "protocol", id: ID_A, hlc: a, deleted: false, data: protocolData("A"), rev: 1 },
			],
			cursor: 1,
			more: false,
		});
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		expect(await db.outbox.count()).toBe(0);
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: a, data: protocolData("A") });
	});

	it("keeps an entry the answer doesn't name", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		const a = (await db.protocols.get(ID_A))!.hlc;
		// A server that takes protocol A, and says nothing about B, not even when it is sent again
		fake.push(0, {
			accepted: [{ type: "protocol", id: ID_A, hlc: a }],
			ignored: [],
			changes: [],
			cursor: 0,
			more: false,
		});
		fake.pull(0, page([], 0));
		fake.push(0, page([], 0));
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		expect((await db.outbox.toArray()).map((e) => e.key)).toEqual([`protocol:${ID_B}`]);
		expect(sent()).toEqual([`protocol:${ID_A}`, `protocol:${ID_B}`, `protocol:${ID_B}`]);
	});

	it("keeps an entry whose record was edited while its push was in flight, and sends the edit next", async () => {
		await saveProtocol(ID_A, protocolData("v1"));
		const pushedStamp = (await db.protocols.get(ID_A))!.hlc;
		fake.push(0, async (request) => {
			await saveProtocol(ID_A, protocolData("v2")); // the push is in flight: this must not wait for it
			return storedFrom(1)(request);
		});
		fake.pull(1, page([], 1));
		fake.push(1, storedFrom(2)); // the run that syncNow queued
		fake.nothingNewAfter(2);
		harness.start();
		await syncNow();
		const editStamp = (await db.protocols.get(ID_A))!.hlc;
		expect(editStamp > pushedStamp).toBe(true);
		expect(fake.pushes().map((r) => r.changes)).toEqual([
			[expect.objectContaining({ id: ID_A, hlc: pushedStamp, data: protocolData("v1") })],
			[expect.objectContaining({ id: ID_A, hlc: editStamp, data: protocolData("v2") })],
		]);
		expect(await getProtocol(ID_A)).toMatchObject({ name: "v2" });
		expect(await db.outbox.count()).toBe(0);
	});

	it("a deletion is pushed as a tombstone and its entry cleared", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await deleteProtocol(ID_A);
		const { hlc } = (await db.protocols.get(ID_A))!;
		// It was the only protocol, so the starter and the settings are written and sent too, and its archived target
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(4);
		harness.start();
		await syncNow();
		expect(fake.pushes()[0]!.changes).toContainEqual({
			type: "protocol",
			id: ID_A,
			hlc,
			deleted: true,
		});
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
	});

	it("pushes nothing when the outbox is empty (it only pulls)", async () => {
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		// The run on start, and the one syncNow queued
		expect(fake.requests).toEqual([
			{ cursor: 0, changes: [] },
			{ cursor: 0, changes: [] },
		]);
	});
});
