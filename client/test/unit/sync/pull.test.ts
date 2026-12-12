// M4 step 10 (#96), the pull half of one sync: pulling until `more` is false, storing the cursor, and applying pulled
// changes with last-write-wins, a pending local change first, tombstones kept, and every pulled stamp merged into the
// clock. See push.test.ts for the service's API; the server is the fake in support/fake-sync-server.ts.
import { db } from "@/data/db.ts";
import { getClock, getCursor, setCursor } from "@/data/meta.ts";
import { getCurrentProtocol, getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { syncNow } from "@/sync/sync-service.ts";
import { Hlc, parseHlc } from "@workout-optimizer/shared";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";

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
} from "../support/builders.ts";
import { fakeSyncServer } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const { fake, msw } = fakeSyncServer();
const harness = syncHarness();

const protocolChange = (id: string, name: string, hlc: Hlc, deleted = false) =>
	deleted
		? ({ type: "protocol", id, hlc, deleted: true } as const)
		: ({ type: "protocol", id, hlc, deleted: false, data: protocolData(name) } as const);

/** Saves a protocol, syncs it, and returns its stamp: the server then holds the same stamp. */
async function syncedProtocol(id: string, name: string): Promise<Hlc> {
	await saveProtocol(id, protocolData(name));
	await syncNow();
	return (await db.protocols.get(id))!.hlc;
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
		for (const [i, id] of ids.entries()) fake.seed(protocolChange(id, `P${i}`, remoteStamp(0, i)));
		fake.pageSize = 2;
		harness.start();
		await syncNow();
		expect(fake.requests.slice(0, 3).map((r) => r.cursor)).toEqual([0, 2, 4]);
		expect(fake.requests.slice(0, 3).every((r) => r.changes.length === 0)).toBe(true);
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
		fake.seed(protocolChange(ID_A, "A", remoteStamp()));
		fake.seed(protocolChange(ID_B, "B", remoteStamp()));
		harness.start();
		await syncNow();
		expect(await getCursor()).toBe(2);
		expect(fake.requests.at(-1)!.cursor).toBe(2); // the next sync starts from it
	});

	it("accepts a LOWER cursor than the one it sent (the server started over) and pulls from 0", async () => {
		fake.seed(protocolChange(ID_A, "A", remoteStamp()));
		fake.seed(protocolChange(ID_B, "B", remoteStamp()));
		fake.seed(protocolChange(ID_C, "C", remoteStamp()));
		await setCursor(50);
		harness.start();
		await syncNow();
		expect(fake.requests[0]!.cursor).toBe(50);
		expect(await getCursor()).toBe(3);
		expect(await db.protocols.count()).toBe(3);
	});

	it("applies the changes that come back with a push, without asking again", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		const other = protocolChange(ID_B, "From another device", remoteStamp());
		let first = true;
		msw.use(
			http.post("*/api/sync", async ({ request }) => {
				const body = (await request.json()) as {
					cursor: number;
					changes: { type: string; id: string; hlc: string }[];
				};
				const accepted = body.changes.map(({ type, id, hlc }) => ({ type, id, hlc }));
				if (!first)
					return HttpResponse.json({
						accepted: [],
						ignored: [],
						changes: [],
						cursor: body.cursor,
						more: false,
					});
				first = false;
				return HttpResponse.json({
					accepted,
					ignored: [],
					changes: [{ ...other, rev: 7 }],
					cursor: 7,
					more: false,
				});
			})
		);
		harness.start();
		await syncNow();
		expect(await getProtocol(ID_B)).toMatchObject({ name: "From another device" });
		expect(await getCursor()).toBe(7);
		expect(await db.outbox.count()).toBe(0);
	});
});

describe("applying a pulled change: last write wins by stamp", () => {
	it("a new record is written as pulled", async () => {
		const hlc = remoteStamp();
		fake.seed(protocolChange(ID_A, "From the server", hlc));
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toEqual({
			id: ID_A,
			hlc,
			deleted: false,
			data: protocolData("From the server"),
		});
		expect(await db.outbox.count()).toBe(0); // pulled data is not sent back
	});

	it("an older pulled change doesn't overwrite the local record", async () => {
		harness.start();
		const local = await syncedProtocol(ID_A, "Local");
		fake.seed(protocolChange(ID_A, "Older", shiftStamp(local, -5000)));
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: local, data: protocolData("Local") });
	});

	it("a pulled change with the same stamp changes nothing", async () => {
		harness.start();
		const local = await syncedProtocol(ID_A, "Local");
		fake.seed(protocolChange(ID_A, "Same stamp, other data", local));
		await syncNow();
		expect((await db.protocols.get(ID_A))?.data?.name).toBe("Local");
	});

	it("a newer pulled change overwrites it", async () => {
		harness.start();
		const local = await syncedProtocol(ID_A, "Local");
		const newer = shiftStamp(local, 5000);
		fake.seed(protocolChange(ID_A, "Newer", newer));
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer,
			deleted: false,
			data: protocolData("Newer"),
		});
		expect(await db.outbox.count()).toBe(0);
	});

	it("a pending local change wins over an older pulled one (and stays queued)", async () => {
		await saveProtocol(ID_A, protocolData("Local edit"));
		const local = (await db.protocols.get(ID_A))!;
		const older = protocolChange(ID_A, "Older", shiftStamp(local.hlc, -5000));
		// A server that doesn't take the push this time but offers the older record.
		msw.use(
			http.post("*/api/sync", async ({ request }) => {
				await request.text();
				return HttpResponse.json({
					accepted: [],
					ignored: [],
					changes: [{ ...older, rev: 1 }],
					cursor: 1,
					more: false,
				});
			})
		);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: local.hlc,
			data: protocolData("Local edit"),
		});
		expect((await db.outbox.get(`protocol:${ID_A}`))?.hlc).toBe(local.hlc);
	});

	it("a pulled change newer than a pending local one replaces the record", async () => {
		await saveProtocol(ID_A, protocolData("Local edit"));
		const local = (await db.protocols.get(ID_A))!;
		const newer = protocolChange(ID_A, "Newer", shiftStamp(local.hlc, 5000));
		msw.use(
			http.post("*/api/sync", () =>
				HttpResponse.json({
					accepted: [],
					ignored: [],
					changes: [{ ...newer, rev: 1 }],
					cursor: 1,
					more: false,
				})
			)
		);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer.hlc,
			data: protocolData("Newer"),
		});
	});

	it("a pulled tombstone deletes the record, keeping the tombstone and no data", async () => {
		harness.start();
		const local = await syncedProtocol(ID_A, "Local");
		const stamp = shiftStamp(local, 5000);
		fake.seed(protocolChange(ID_A, "", stamp, true));
		await syncNow();
		const record = (await db.protocols.get(ID_A))!;
		expect(record).toMatchObject({ hlc: stamp, deleted: true });
		expect(record.data).toBeUndefined();
		expect(await listSavedProtocols()).toEqual([]);
	});

	it("an older pulled tombstone does not delete a newer local record", async () => {
		harness.start();
		const local = await syncedProtocol(ID_A, "Local");
		fake.seed(protocolChange(ID_A, "", shiftStamp(local, -5000), true));
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			deleted: false,
			data: protocolData("Local"),
		});
	});

	it("a pulled tombstone for a record never seen is kept, so an older change can't bring it back", async () => {
		const stamp = remoteStamp(0);
		fake.seed(protocolChange(ID_A, "", stamp, true));
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: stamp, deleted: true });
		fake.seed(protocolChange(ID_A, "Older", shiftStamp(stamp, -1000)));
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({ hlc: stamp, deleted: true });
	});

	it("pulled entries get their date and targetId, also as a tombstone (a UUID target id contains hyphens)", async () => {
		const live = {
			type: "entry",
			id: `2026-12-04:${TARGET_X}`,
			hlc: remoteStamp(),
			deleted: false,
			data: entryData("2026-12-04", TARGET_X),
		} as const;
		const gone = {
			type: "entry",
			id: `2026-12-03:${TARGET_Y}`,
			hlc: remoteStamp(0, 1),
			deleted: true,
		} as const;
		fake.seed(live);
		fake.seed(gone);
		harness.start();
		await syncNow();
		expect(await db.entries.get(live.id)).toMatchObject({
			date: "2026-12-04",
			targetId: TARGET_X,
			deleted: false,
			data: live.data,
		});
		const tombstone = (await db.entries.get(gone.id))!;
		expect(tombstone).toMatchObject({ date: "2026-12-03", targetId: TARGET_Y, deleted: true });
		expect(tombstone.data).toBeUndefined();
		expect(await db.entries.where("[targetId+date]").equals([TARGET_X, "2026-12-04"]).count()).toBe(
			1
		);
	});

	it("a pulled settings record switches the current protocol", async () => {
		fake.seed(protocolChange(ID_A, "Alpha", remoteStamp()));
		fake.seed({
			type: "settings",
			id: "settings",
			hlc: remoteStamp(0, 1),
			deleted: false,
			data: { currentProtocolId: ID_A },
		});
		harness.start();
		await syncNow();
		expect((await getCurrentProtocol())?.id).toBe(ID_A);
	});
});

describe("merging pulled stamps into the clock", () => {
	it("the next local stamp is newer than every pulled stamp, even one 30 s ahead of this device's clock", async () => {
		const ahead = remoteStamp(30_000, 5);
		fake.seed(protocolChange(ID_A, "From a device whose clock is ahead", ahead));
		fake.seed(protocolChange(ID_B, "Older one", remoteStamp(-60_000)));
		harness.start();
		await syncNow();
		expect((await getClock())! > ahead).toBe(true);
		await saveProtocol(ID_C, protocolData("Mine"));
		const mine = (await db.protocols.get(ID_C))!.hlc;
		expect(mine > ahead).toBe(true);
		expect(parseHlc(mine).node).not.toBe(parseHlc(ahead).node);
	});
});
