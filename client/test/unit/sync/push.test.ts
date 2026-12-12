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
//   scheduleSync(): void              the debounced request the data layer makes after a write
//   getSyncStatus(): "idle" | "syncing" | "error"
//   useSyncStatus(): { status, pending }   hook over the two values above and the outbox size
// The service talks to the API through `call(sync, { body: { cursor, changes } })` (client/src/api/call.ts).
// Every test here uses an in-memory fake of POST /api/sync (support/fake-sync-server.ts).
import { db } from "@/data/db.ts";
import { saveEntry } from "@/data/entries.ts";
import { countPending } from "@/data/meta.ts";
import { deleteProtocol, setCurrentProtocol } from "@/data/protocols.ts";
import { syncNow } from "@/sync/sync-service.ts";
import { SYNC_LIMITS } from "@workout-optimizer/shared";
import { HttpResponse, http } from "msw";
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
import { fakeSyncServer } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const { fake, msw } = fakeSyncServer();
const harness = syncHarness();

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const bigProtocol = (name: string, character: string) =>
	protocolData(
		name,
		Array.from({ length: 30 }, (_, i) =>
			target(crypto.randomUUID(), `Target ${i}`, { description: character.repeat(1000) })
		)
	);

describe("pushing the outbox", () => {
	it("sends 101 changes in 2 requests: 100, then 1, each with cursor 0 before anything is pulled", async () => {
		for (const date of days(101)) await saveEntry(date, TARGET_X, entryData(date, TARGET_X));
		harness.start();
		await syncNow();
		expect(fake.pushes().map((r) => r.changes.length)).toEqual([SYNC_LIMITS.pushMaxChanges, 1]);
		expect(fake.pushes()[0]!.cursor).toBe(0);
		expect(fake.records.size).toBe(101);
		expect(await countPending()).toBe(0);
	});

	it("builds each change from the current record: { type, id, hlc, deleted, data? }, a tombstone without data", async () => {
		await saveProtocol(ID_A, protocolData("Mine"));
		await setCurrentProtocol(ID_A);
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await saveEntry("2026-12-03", TARGET_X, null);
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
		harness.start();
		await syncNow();
		expect(fake.pushes().map((r) => r.changes.length)).toEqual([2, 1]);
		for (const [i, request] of fake.requests.entries()) {
			if (request.changes.length > 0) expect(fake.sizes[i]).toBeLessThan(SYNC_LIMITS.pushMaxBytes);
		}
		expect(fake.records.size).toBe(3);
		expect(await countPending()).toBe(0);
	});

	it("sends a change bigger than pushMaxBytes alone, in its own request, and still sends the rest", async () => {
		const huge = bigProtocol("Huge", "€"); // 3 bytes per character
		expect(bytes(huge)).toBeGreaterThan(SYNC_LIMITS.pushMaxBytes);
		await saveProtocol(ID_A, huge);
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		harness.start();
		await syncNow();
		const pushes = fake.pushes();
		const hugeRequest = pushes.find((r) => r.changes.some((c) => c.type === "protocol"))!;
		expect(hugeRequest.changes).toHaveLength(1);
		expect(pushes.flatMap((r) => r.changes)).toHaveLength(3);
		expect(fake.records.size).toBe(3);
		expect(await countPending()).toBe(0);
	});
});

describe("clearing the outbox after the answer", () => {
	it("removes entries the server accepted and entries it ignored (a duplicate or an older stamp)", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		const local = (await db.protocols.get(ID_B))!;
		fake.seed({
			type: "protocol",
			id: ID_B,
			hlc: shiftStamp(local.hlc, 60_000),
			deleted: false,
			data: protocolData("Server B"),
		});
		harness.start();
		await syncNow();
		expect(await db.outbox.count()).toBe(0);
		expect(fake.records.get(`protocol:${ID_A}`)?.type).toBe("protocol"); // accepted
		expect((fake.records.get(`protocol:${ID_B}`) as { data: { name: string } }).data.name).toBe(
			"Server B"
		); // ignored
	});

	it("keeps an entry the answer doesn't name", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		// A server that only ever accepts protocol A.
		msw.use(
			http.post("*/api/sync", async ({ request }) => {
				const body = (await request.json()) as {
					cursor: number;
					changes: { type: string; id: string; hlc: string }[];
				};
				const a = body.changes
					.filter((c) => c.id === ID_A)
					.map(({ type, id, hlc }) => ({ type, id, hlc }));
				return HttpResponse.json({
					accepted: a,
					ignored: [],
					changes: [],
					cursor: body.cursor,
					more: false,
				});
			})
		);
		harness.start();
		await syncNow();
		expect((await db.outbox.toArray()).map((e) => e.key)).toEqual([`protocol:${ID_B}`]);
	});

	it("keeps an entry whose record was edited while its push was in flight, and sends the edit next", async () => {
		await saveProtocol(ID_A, protocolData("v1"));
		const pushedStamp = (await db.protocols.get(ID_A))!.hlc;
		let edited = false;
		fake.beforeRespond = async (request) => {
			if (edited || request.changes.length === 0) return;
			edited = true;
			await saveProtocol(ID_A, protocolData("v2")); // the push is in flight: this must not wait for it
		};
		harness.start();
		await syncNow();
		const editStamp = (await db.protocols.get(ID_A))!.hlc;
		expect(editStamp > pushedStamp).toBe(true);
		expect(fake.pushes()[0]!.changes[0]).toMatchObject({ hlc: pushedStamp, data: { name: "v1" } });
		// The edit may go out in a later run of its own (the debounce); make sure one has run, then it must be on the server.
		await syncNow();
		expect(fake.records.get(`protocol:${ID_A}`)?.hlc).toBe(editStamp);
		expect((fake.records.get(`protocol:${ID_A}`) as { data: { name: string } }).data.name).toBe(
			"v2"
		);
		expect(await db.outbox.count()).toBe(0);
	});

	it("a deletion is pushed as a tombstone and its entry cleared", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		await deleteProtocol(ID_A);
		harness.start();
		await syncNow();
		expect(fake.records.get(`protocol:${ID_A}`)).toMatchObject({ deleted: true });
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
	});

	it("pushes nothing when the outbox is empty (it only pulls)", async () => {
		harness.start();
		await syncNow();
		expect(fake.pushes()).toEqual([]);
		expect(fake.requests.length).toBeGreaterThan(0);
		expect(fake.requests.every((r) => r.changes.length === 0)).toBe(true);
	});
});
