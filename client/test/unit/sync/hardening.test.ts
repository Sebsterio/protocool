// M4 step 10 (#96), review fixes for the sync service.
//
// Contract these tests fix:
//   - startSync takes `userId: () => string | null` (not isSignedIn). A run syncs only when meta.accountId equals
//     userId(); and applyResponse checks it again inside its transaction and writes nothing on a mismatch (cursor,
//     outbox and records stay as they were).
//   - A 400 doesn't stop the sync: the changes it names (`changes.<n>…` in error.fields) are set aside (their outbox
//     entries removed, the records kept, counted in useSyncStatus().rejected), the recovery of the batch is sent again, the
//     other batches follow, then the pull. A 400 naming no change sends that batch one change at a time.
//   - A pulled change that wins over the local record also removes the record's pending outbox entry.
//   - clearLocalData() first stops the sync triggers and waits for a running sync.
//   - A request that takes longer than `requestTimeoutMs` is aborted and counts as a network error.
import { db } from "@/data/db.ts";
import { clearLocalData } from "@/data/local-data.ts";
import { countPending, getCursor, setMeta } from "@/data/meta.ts";
import { ensureStarter, getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { getSyncStatus, syncNow, useSyncStatus } from "@/sync/sync-service.ts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { formatHlc } from "@workout-optimizer/shared";
import type { Hlc } from "@workout-optimizer/shared";
import { HttpResponse, delay, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { until } from "../support/async.ts";
import {
	ID_A,
	ID_B,
	TARGET_X,
	entryData,
	protocolData,
	remoteStamp,
	shiftStamp,
} from "../support/builders.ts";
import { fakeSyncServer } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { USER, syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const { fake, msw } = fakeSyncServer();
const harness = syncHarness();
afterEach(cleanup);

const DATE = "2026-01-01";
const protocolChange = (id: string, name: string, hlc: Hlc) =>
	({ type: "protocol", id, hlc, deleted: false, data: protocolData(name) }) as const;

/** An entry the schemas refuse (1001-character notes), put straight into the database and the outbox. */
async function insertBadEntry() {
	const hlc = remoteStamp(0, 0);
	const data = entryData(DATE, TARGET_X, { notes: "x".repeat(1001) });
	await db.entries.put({
		id: `${DATE}:${TARGET_X}`,
		hlc,
		deleted: false,
		data,
		date: DATE,
		targetId: TARGET_X,
	});
	await db.outbox.put({
		key: `entry:${DATE}:${TARGET_X}`,
		type: "entry",
		id: `${DATE}:${TARGET_X}`,
		hlc,
	});
	return hlc;
}

/** A server that answers a validation failure (400 bad_request naming the changes) for entries with long notes. */
function refuseLongNotes() {
	const calls: number[] = [];
	msw.use(
		http.post("*/api/sync", async ({ request }) => {
			const body = (await request.clone().json()) as { changes: { data?: { notes?: string } }[] };
			calls.push(body.changes.length);
			const bad = body.changes.flatMap((c, i) => ((c.data?.notes?.length ?? 0) > 1000 ? [i] : []));
			if (bad.length > 0)
				return HttpResponse.json(
					{
						error: {
							code: "bad_request",
							message: "Invalid",
							fields: bad.map((i) => `body.changes.${i}.data.notes`),
						},
					},
					{ status: 400 }
				);
			return fake.handle({ request });
		})
	);
	return calls;
}

const bareBadRequest = () =>
	HttpResponse.json({ error: { code: "bad_request", message: "Invalid" } }, { status: 400 });

describe("one refused record doesn't stop the sync", () => {
	it("a 400 that names the change: only that change is marked, the rest is resent, the remote change arrives", async () => {
		await saveProtocol(ID_A, protocolData("Valid"));
		await insertBadEntry();
		fake.seed(protocolChange(ID_B, "Remote", remoteStamp(0, 1)));
		const calls = refuseLongNotes();
		const { result } = renderHook(() => useSyncStatus());
		harness.start();
		await syncNow();

		// First request with both changes (refused), then one with the valid protocol alone, then the pull
		expect(calls.slice(0, 2)).toEqual([2, 1]);
		expect(fake.pushes()).toHaveLength(1);
		expect(fake.pushes()[0]!.changes.map((c) => c.id)).toEqual([ID_A]);
		expect(fake.records.has(`entry:${DATE}:${TARGET_X}`)).toBe(false);
		expect((await getProtocol(ID_B))?.name).toBe("Remote");
		// The refused row stays in the outbox, marked, and the record stays
		expect(await db.outbox.get(`entry:${DATE}:${TARGET_X}`)).toMatchObject({ rejected: true });
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
		expect(await countPending()).toBe(1); // still counted as unsent
		expect(await db.entries.get(`${DATE}:${TARGET_X}`)).toBeDefined();
		expect(getSyncStatus()).toBe("idle");
		await waitFor(() => expect(result.current).toMatchObject({ pending: 1, rejected: 1 }));
	});

	it("a bare 400 (no fields, or another code, a proxy's) keeps the whole outbox: status error, nothing marked", async () => {
		await saveProtocol(ID_A, protocolData("Valid"));
		await insertBadEntry();
		msw.use(http.post("*/api/sync", bareBadRequest));
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(2);
		expect(await db.outbox.filter((e) => e.rejected === true).count()).toBe(0);

		msw.use(http.post("*/api/sync", () => HttpResponse.text("Bad Request", { status: 400 })));
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await db.outbox.filter((e) => e.rejected === true).count()).toBe(0);
	});

	it("the mark is stored: a later run skips the row, and a new service instance tries it once more", async () => {
		await insertBadEntry();
		const calls = refuseLongNotes();
		const pushes = () => calls.filter((count) => count > 0);
		harness.start();
		await syncNow();
		expect(pushes()).toEqual([1]);
		expect((await db.outbox.get(`entry:${DATE}:${TARGET_X}`))?.rejected).toBe(true);
		await syncNow();
		expect(pushes()).toEqual([1]); // skipped: only the pull ran, not another push

		// A restart (a new service instance) clears the mark and tries again; refused again, marked again
		harness.start();
		await syncNow();
		expect(pushes()).toEqual([1, 1]);
		expect((await db.outbox.get(`entry:${DATE}:${TARGET_X}`))?.rejected).toBe(true);
	});

	it("after a restart a row the server now accepts is sent", async () => {
		await insertBadEntry();
		refuseLongNotes();
		harness.start();
		await syncNow();
		expect((await db.outbox.get(`entry:${DATE}:${TARGET_X}`))?.rejected).toBe(true);

		// A fixed client: the record is valid now, and the server accepts it
		await db.entries.update(`${DATE}:${TARGET_X}`, { data: entryData(DATE, TARGET_X) });
		msw.use(http.post("*/api/sync", fake.handle));
		harness.start();
		await syncNow();
		expect(fake.records.has(`entry:${DATE}:${TARGET_X}`)).toBe(true);
		expect(await countPending()).toBe(0);
	});

	it("a later valid edit of the marked record replaces the row with a normal one and is sent", async () => {
		await insertBadEntry();
		refuseLongNotes();
		harness.start();
		await syncNow();
		const { saveEntry } = await import("@/data/entries.ts");
		await saveEntry(DATE, TARGET_X, entryData(DATE, TARGET_X));
		expect((await db.outbox.get(`entry:${DATE}:${TARGET_X}`))?.rejected).toBeUndefined();
		await syncNow();
		expect(fake.records.has(`entry:${DATE}:${TARGET_X}`)).toBe(true);
	});
});

describe("only the account the device holds is synced", () => {
	it("never runs for a user other than meta.accountId", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		harness.start({ userId: () => "someone-else" });
		await syncNow();
		expect(fake.requests).toEqual([]);
		expect(await countPending()).toBe(1);
	});

	it("never runs when the device holds no account (no meta.accountId)", async () => {
		await db.meta.delete("accountId");
		await saveProtocol(ID_A, protocolData("A"));
		harness.start();
		await syncNow();
		expect(fake.requests).toEqual([]);
	});

	it("a response that arrives after the account changed writes nothing", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.seed(protocolChange(ID_B, "Remote", remoteStamp(0, 1)));
		fake.beforeRespond = async () => {
			await setMeta("accountId", "another-account"); // as another tab joining another account would
		};
		harness.start();
		await syncNow();
		expect(await getCursor()).toBe(0);
		expect(await getProtocol(ID_B)).toBeUndefined();
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeDefined();
	});
});

describe("the account is checked before every request", () => {
	it("the user changing between two pulled pages stops the run: the second page is never requested", async () => {
		for (const [i, id] of [ID_A, ID_B].entries())
			fake.seed(protocolChange(id, `P${i}`, remoteStamp(0, i)));
		fake.pageSize = 1;
		let user = USER;
		fake.beforeRespond = () => {
			user = "someone-else"; // the session changes while the first page is out
		};
		harness.start({ userId: () => user });
		await syncNow();
		expect(fake.requests).toHaveLength(1);
		expect(getSyncStatus()).toBe("idle");
	});
});

describe("clearing the local data during a sync", () => {
	it("waits for the running sync, and nothing of the old account is left", async () => {
		await saveProtocol(ID_A, protocolData("Old"));
		fake.seed(protocolChange(ID_B, "Remote", remoteStamp(0, 1)));
		let release!: () => void;
		const blocked = new Promise<void>((resolve) => (release = resolve));
		fake.beforeRespond = () => blocked;
		harness.start();
		await until(() => fake.inflight === 1);

		let cleared = false;
		const clearing = clearLocalData().then(() => (cleared = true));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(cleared).toBe(false); // waits for the sync in flight
		release();
		await clearing;

		expect(fake.inflight).toBe(0);
		expect((await listSavedProtocols()).map((p) => p.id)).toEqual(["standard"]);
		expect(await db.entries.count()).toBe(0);
	});
});

describe("a stuck outbox entry", () => {
	it("a pulled change that wins over a local edit made during the sync removes the edit's outbox entry", async () => {
		await saveProtocol(ID_A, protocolData("First"));
		let newer: Hlc | undefined;
		msw.use(
			http.post("*/api/sync", async () => {
				// A local edit while the request is out
				await saveProtocol(ID_A, protocolData("During"));
				newer = shiftStamp((await db.protocols.get(ID_A))!.hlc, 5000);
				return HttpResponse.json({
					accepted: [],
					ignored: [],
					changes: [{ ...protocolChange(ID_A, "Remote wins", newer), rev: 1 }],
					cursor: 1,
					more: false,
				});
			})
		);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer,
			data: protocolData("Remote wins"),
		});
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
	});
});

describe("request timeout", () => {
	it("aborts a request that takes too long: the status is error and the outbox is kept", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		msw.use(
			http.post("*/api/sync", async () => {
				await delay("infinite");
				return HttpResponse.json({});
			})
		);
		harness.start({ requestTimeoutMs: 50 });
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
	});
});

// A starter protocol written on a device whose first sync fails, with the account's edited starter on the server
describe("defaults never overwrite the account's own records", () => {
	const floorOf = async () =>
		formatHlc({ wall: 0, counter: 0, node: (await db.meta.get("node"))!.value as string });

	it("a device with an unchanged starter and an entry signs in: the account's edited starter and current protocol survive", async () => {
		await ensureStarter(); // first start, floor-stamped
		const { saveEntry } = await import("@/data/entries.ts");
		await saveEntry(DATE, "standard-arms", entryData(DATE, "standard-arms"));
		const edited = { ...protocolData("Edited starter"), description: "mine" };
		fake.seed({
			type: "protocol",
			id: "standard",
			hlc: remoteStamp(-1000, 0),
			deleted: false,
			data: edited,
		});
		fake.seed({
			type: "protocol",
			id: ID_A,
			hlc: remoteStamp(-900, 0),
			deleted: false,
			data: protocolData("Account current"),
		});
		fake.seed({
			type: "settings",
			id: "settings",
			hlc: remoteStamp(-800, 0),
			deleted: false,
			data: { currentProtocolId: ID_A },
		});
		const { enqueueAll } = await import("@/data/local-data.ts");
		await enqueueAll();
		harness.start();
		await syncNow();

		// On the server the account's records stay
		expect((fake.records.get("protocol:standard") as { data: unknown }).data).toEqual(edited);
		expect((fake.records.get("settings:settings") as { data: unknown }).data).toEqual({
			currentProtocolId: ID_A,
		});
		// and locally too
		expect((await getProtocol("standard"))?.name).toBe("Edited starter");
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: ID_A });
	});

	it("the first sync after joining fails, then ensureStarter runs and a later sync succeeds: no overwrite", async () => {
		const edited = protocolData("Edited starter");
		fake.seed({
			type: "protocol",
			id: "standard",
			hlc: remoteStamp(-1000, 0),
			deleted: false,
			data: edited,
		});
		fake.seed({
			type: "settings",
			id: "settings",
			hlc: remoteStamp(-900, 0),
			deleted: false,
			data: { currentProtocolId: "standard" },
		});
		harness.start();
		msw.use(http.post("*/api/sync", () => HttpResponse.error()));
		await syncNow();
		expect(getSyncStatus()).toBe("error");

		await ensureStarter(); // what joining does after the (failed) first sync
		expect((await db.protocols.get("standard"))!.hlc).toBe(await floorOf());
		msw.resetHandlers();
		await syncNow();

		expect((fake.records.get("protocol:standard") as { data: unknown }).data).toEqual(edited);
		expect((await getProtocol("standard"))?.name).toBe("Edited starter");
	});
});
