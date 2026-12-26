// M4 step 10 (#96), review fixes for the sync service.
//
// Contract these tests fix:
//   - startSync takes `userId: () => string | null` (not isSignedIn). A run syncs only when meta.accountId equals
//     userId(); and applyResponse checks it again inside its transaction and writes nothing on a mismatch (cursor,
//     outbox and records stay as they were).
//   - A 400 doesn't stop the sync: the changes it names (`changes.<n>…` in error.fields) are set aside (their outbox
//     entries marked, the records kept, counted in useSyncStatus().rejected), the rest of the batch is sent again, the
//     other batches follow, then the pull. A 400 naming no change counts as a failed run: everything stays queued.
//   - A pulled change that wins over the local record also removes the record's pending outbox entry.
//   - clearLocalData() first stops the sync triggers and waits for a running sync.
//   - A request that takes longer than `requestTimeoutMs` is aborted and counts as a network error.
// The server's answers are scripted (support/fake-sync-server.ts); which changes the real server refuses, ignores and
// sends back is tested in test/api/sync.test.js. `harness.start()` then `await syncNow()` is two runs.
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { enqueueAll, joinDevice } from "@/data/local-data.ts";
import { countPending, getCursor, getNode, setCursor, setMeta, setMode } from "@/data/meta.ts";
import { ensureStarter, getProtocol, listSavedProtocols } from "@/data/protocols.ts";
import { AccountChanged, pendingChanges } from "@/data/sync-store.ts";
import { getSyncStatus, leaveGuestMode, syncNow, useSyncStatus } from "@/sync/sync-service.ts";
import type { Hlc, PulledChange } from "@app/shared";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { flushIo, until } from "../support/async.ts";
import {
	ID_A,
	ID_B,
	TARGET_X,
	entryData,
	protocolData,
	remoteStamp,
	shiftStamp,
} from "../support/builders.ts";
import { clearDevice } from "../support/clear-device.ts";
import { saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import type { Failure } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { USER, syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();
afterEach(cleanup);

const DATE = "2026-01-01";
const ENTRY = `${DATE}:${TARGET_X}`;
const live = (rev: number, id: string, name: string, hlc: Hlc): PulledChange => ({
	type: "protocol",
	id,
	hlc,
	deleted: false,
	data: protocolData(name),
	rev,
});

/** The server's validation failure for the change with this index. */
const refused = (index: number): Failure => ({
	status: 400,
	body: {
		error: {
			code: "bad_request",
			message: `Invalid fields: changes.${index}.data.notes`,
			fields: [`changes.${index}.data.notes`],
		},
	},
});

const saveRefusedEntry = () => saveEntry(DATE, TARGET_X, entryData(DATE, TARGET_X));
/** The ids of the changes in each push. */
const pushedIds = () => fake.pushes().map((r) => r.changes.map((c) => c.id));

describe("one refused record doesn't stop the sync", () => {
	it("a 400 that names the change: only that change is marked, the rest is resent, the remote change arrives", async () => {
		await saveProtocol(ID_A, protocolData("Valid"));
		await saveRefusedEntry();
		fake.push(0, refused(0)); // the outbox is sent in key order: the entry, then the protocol
		fake.push(0, storedFrom(1));
		fake.pull(1, page([live(2, ID_B, "Remote", remoteStamp(0, 1))], 2));
		fake.nothingNewAfter(2);
		const { result } = renderHook(() => useSyncStatus());
		harness.start();
		await syncNow();

		// First request with both changes (refused), then one with the valid protocol alone, then the pull
		expect(pushedIds()).toEqual([[ENTRY, ID_A], [ID_A]]);
		expect((await getProtocol(ID_B))?.name).toBe("Remote");
		// The refused row stays in the outbox, marked, and the record stays
		expect(await db.outbox.get(`entry:${ENTRY}`)).toMatchObject({ rejected: 1 });
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
		expect(await countPending()).toBe(1); // still counted as unsent
		expect(await db.entries.get(ENTRY)).toBeDefined();
		expect(getSyncStatus()).toBe("idle");
		await waitFor(() => expect(result.current).toMatchObject({ pending: 1, rejected: 1 }));
	});

	it("a bare 400 (no fields, or another code, a proxy's) keeps the whole outbox: status error, nothing marked", async () => {
		await saveProtocol(ID_A, protocolData("Valid"));
		await saveRefusedEntry();
		const bare: Failure = {
			status: 400,
			body: { error: { code: "bad_request", message: "Invalid" } },
		};
		fake.push(0, bare);
		fake.push(0, bare);
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(2);
		expect(await db.outbox.filter((e) => e.rejected === 1).count()).toBe(0);

		fake.push(0, { status: 400, body: "Bad Request" });
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(2);
		expect(await db.outbox.filter((e) => e.rejected === 1).count()).toBe(0);
	});

	it("the mark is stored: a later run skips the row, and a new service instance tries it once more", async () => {
		await saveRefusedEntry();
		fake.push(0, refused(0));
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		expect(pushedIds()).toEqual([[ENTRY]]);
		expect((await db.outbox.get(`entry:${ENTRY}`))?.rejected).toBe(1);
		await syncNow();
		expect(pushedIds()).toEqual([[ENTRY]]); // skipped: only the pull ran, not another push

		// A restart (a new service instance) clears the mark and tries again; refused again, marked again
		fake.push(0, refused(0));
		harness.start();
		await syncNow();
		expect(pushedIds()).toEqual([[ENTRY], [ENTRY]]);
		expect((await db.outbox.get(`entry:${ENTRY}`))?.rejected).toBe(1);
	});

	it("after a restart a row the server now accepts is sent", async () => {
		await saveRefusedEntry();
		fake.push(0, refused(0));
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		expect((await db.outbox.get(`entry:${ENTRY}`))?.rejected).toBe(1);

		fake.push(0, storedFrom(1)); // a fixed server
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		expect(pushedIds()).toEqual([[ENTRY], [ENTRY]]);
		expect(await countPending()).toBe(0);
	});

	it("#423: an edit made while the refused push is open isn't marked, and is sent", async () => {
		await saveRefusedEntry();
		const edit = entryData(DATE, TARGET_X, { notes: "Shorter" });
		fake.push(0, async () => {
			await saveEntry(DATE, TARGET_X, edit);
			return refused(0);
		});
		fake.pull(0, page([], 0));
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		await syncNow();
		expect(fake.pushes()[1]!.changes).toEqual([
			expect.objectContaining({ id: ENTRY, deleted: false, data: edit }),
		]);
		expect(await countPending()).toBe(0);
	});

	it("#423: a 400 that names a change beyond the batch counts as a failed run, and isn't resent", async () => {
		await saveRefusedEntry();
		fake.push(0, refused(1));
		fake.push(0, refused(1));
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(pushedIds()).toEqual([[ENTRY], [ENTRY]]); // one push in each of the two runs
		expect((await db.outbox.get(`entry:${ENTRY}`))?.rejected).toBeUndefined();
	});

	it("#423: an outbox row without its record doesn't hide the pulled record", async () => {
		harness.start();
		fake.pull(0, async () => {
			const type = "protocol";
			await db.outbox.put({ key: `${type}:${ID_B}`, type, id: ID_B, hlc: remoteStamp(9, 1) });
			return page([live(1, ID_B, "Remote", remoteStamp(0, 1))], 1);
		});
		fake.nothingNewAfter(1);
		await syncNow();
		expect((await getProtocol(ID_B))?.name).toBe("Remote");
	});

	it("a later valid edit of the marked record replaces the row with a normal one and is sent", async () => {
		await saveRefusedEntry();
		fake.push(0, refused(0));
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		const edit = entryData(DATE, TARGET_X, { notes: "Shorter" });
		await saveEntry(DATE, TARGET_X, edit);
		expect((await db.outbox.get(`entry:${ENTRY}`))?.rejected).toBeUndefined();
		fake.push(0, storedFrom(1));
		fake.pull(1, page([], 1));
		await syncNow();
		expect(fake.pushes()[1]!.changes).toEqual([
			expect.objectContaining({ id: ENTRY, deleted: false, data: edit }),
		]);
		expect(await countPending()).toBe(0);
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
		fake.push(0, async (request) => {
			await setMeta("accountId", "another-account"); // as another tab joining another account would
			const answer = storedFrom(2)(request);
			return {
				...answer,
				changes: [live(1, ID_B, "Remote", remoteStamp(0, 1)), ...answer.changes],
			};
		});
		harness.start();
		await syncNow();
		expect(fake.requests).toHaveLength(1);
		expect(await getCursor()).toBe(0);
		expect(await getProtocol(ID_B)).toBeUndefined();
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeDefined();
	});
});

describe("the device's data is replaced while a request is out (#222)", () => {
	it("#222: an answer for the same account, cleared and joined again meanwhile, writes nothing", async () => {
		await setCursor(40);
		fake.pull(40, async () => {
			// Another tab: logged out and signed in again as the same user
			await db.transaction("rw", db.allTables, async () => {
				for (const table of db.allTables) await table.clear();
				await getNode();
			});
			await joinDevice(USER);
			return page([live(41, ID_A, "Late", remoteStamp())], 41);
		});
		harness.start();
		await until(() => fake.requests.length === 1 && getSyncStatus() === "idle");
		// The cursor would skip the 40 changes before it, which the device doesn't have any more
		expect(await getCursor()).toBe(0);
		expect(await getProtocol(ID_A)).toBeUndefined();
	});

	it("#222: the outbox is read only from the data the sync runs for", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		const device = await readDevice();
		await setMeta("accountId", "another-account");
		await expect(pendingChanges(device)).rejects.toBeInstanceOf(AccountChanged);
	});
});

describe("the account is checked before every request", () => {
	it("the user changing between two pulled pages stops the run: the second page is never requested", async () => {
		let user = USER;
		fake.pull(0, () => {
			user = "someone-else"; // the session changes while the first page is out
			return page([live(1, ID_A, "P0", remoteStamp())], 1, true);
		});
		harness.start({ userId: () => user });
		await syncNow();
		expect(fake.requests).toHaveLength(1);
		expect(getSyncStatus()).toBe("idle");
	});
});

describe("clearing the local data during a sync", () => {
	it("ADR 0034: waits for the running sync, and nothing of the old account is left", async () => {
		await saveProtocol(ID_A, protocolData("Old"));
		const gate = Promise.withResolvers<void>();
		fake.push(0, async (request) => {
			await gate.promise;
			return storedFrom(1)(request);
		});
		fake.pull(1, page([live(2, ID_B, "Remote", remoteStamp(0, 1))], 2));
		harness.start();
		await until(() => fake.requests.length === 1);

		let cleared = false;
		const clearing = clearDevice().then(() => (cleared = true));
		await flushIo(); // nothing to wait for: the clear is held behind the open request
		expect(cleared).toBe(false); // waits for the sync in flight
		gate.resolve();
		await clearing;

		expect(fake.requests).toHaveLength(2); // the run went to its end first
		expect(getSyncStatus()).toBe("idle");
		expect((await listSavedProtocols()).map((p) => p.id)).toEqual(["standard"]);
		expect(await db.entries.count()).toBe(0);
	});

	it("ADR 0034: leaving guest mode waits for the running sync too", async () => {
		await saveProtocol(ID_A, protocolData("Old"));
		const gate = Promise.withResolvers<void>();
		fake.push(0, async (request) => {
			await gate.promise;
			return storedFrom(1)(request);
		});
		fake.pull(1, page([live(2, ID_B, "Remote", remoteStamp(0, 1))], 2));
		harness.start();
		await until(() => fake.requests.length === 1);
		await setMode("guest"); // chosen while the request is out

		let left = false;
		const leaving = leaveGuestMode(await readDevice()).then(() => (left = true));
		await flushIo();
		expect(left).toBe(false);
		gate.resolve();
		await leaving;

		expect((await listSavedProtocols()).map((p) => p.id)).toEqual(["standard"]);
	});

	it("ADR 0034: no sync starts until the device is cleared, not even one already queued; then sync works again", async () => {
		const gate = Promise.withResolvers<void>();
		fake.pull(0, async () => {
			await gate.promise;
			return page([live(1, ID_B, "Remote", remoteStamp(0, 1))], 1);
		});
		harness.start({ debounceMs: 1 });
		await until(() => fake.requests.length === 1);
		const queued = syncNow();

		const clearing = clearDevice();
		const during = syncNow();
		window.dispatchEvent(new Event("online"));
		gate.resolve();
		await Promise.all([clearing, queued, during]);
		expect(fake.requests).toHaveLength(1); // only the run that was in flight
		expect((await listSavedProtocols()).map((p) => p.id)).toEqual(["standard"]);
		expect(await getCursor()).toBe(0);

		// The next account on this device
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(2);
		await setMode("account");
		await setMeta("accountId", USER);
		await syncNow();
		expect(fake.pushes()[0]!.changes.map((c) => c.id)).toEqual(["standard", "settings"]);
	});

	it("ADR 0034: when clearing fails, the data is kept and sync works again", async () => {
		await saveProtocol(ID_A, protocolData("Kept"));
		vi.spyOn(db.meta, "clear").mockRejectedValueOnce(new Error("disk"));
		await expect(clearDevice()).rejects.toThrow("disk");
		expect((await listSavedProtocols()).map((p) => p.id)).toEqual([ID_A]);

		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		harness.start();
		await syncNow();
		expect(await countPending()).toBe(0);
	});
});

describe("a stuck outbox entry", () => {
	it("a pulled change that wins over a local edit made during the sync removes the edit's outbox entry", async () => {
		await saveProtocol(ID_A, protocolData("First"));
		let newer: Hlc | undefined;
		fake.push(0, async (request) => {
			// A local edit while the request is out; another device's change after it is newer still
			await saveProtocol(ID_A, protocolData("During"));
			newer = shiftStamp((await db.protocols.get(ID_A))!.hlc, 5000);
			return {
				...storedFrom(1)(request),
				changes: [live(2, ID_A, "Remote wins", newer)],
				cursor: 2,
			};
		});
		fake.nothingNewAfter(2);
		harness.start();
		await syncNow();
		expect(await db.protocols.get(ID_A)).toMatchObject({
			hlc: newer,
			data: protocolData("Remote wins"),
		});
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeUndefined();
		expect(fake.pushes()).toHaveLength(1); // the edit that lost is never sent
	});
});

describe("request timeout", () => {
	it("aborts a request that takes too long: the status is error and the outbox is kept", async () => {
		await saveProtocol(ID_A, protocolData("A"));
		fake.push(0, "no answer");
		fake.push(0, "no answer");
		harness.start({ requestTimeoutMs: 50 });
		await syncNow();
		expect(getSyncStatus()).toBe("error");
		expect(await countPending()).toBe(1);
	});
});

// A starter protocol written on a device whose first sync fails, with the account's edited starter on the server. That
// the server ignores the defaults' floor stamps is tested in test/api/sync.test.js.
describe("defaults never overwrite the account's own records", () => {
	/** The floor stamp (ADR 0022): older than any real edit. */
	const floorOf = async () => `000000000000000:00000:${(await db.meta.get("node"))!.value}`;
	const settings = (rev: number, currentProtocolId: string, hlc: Hlc): PulledChange => ({
		type: "settings",
		id: "settings",
		hlc,
		deleted: false,
		data: { currentProtocolId },
		rev,
	});

	it("a device with an unchanged starter and an entry signs in: the account's edited starter and current protocol survive", async () => {
		await ensureStarter(); // first start, floor-stamped
		const entry = entryData(DATE, "standard-shoulders");
		await saveEntry(DATE, "standard-shoulders", entry);
		const entryId = `${DATE}:standard-shoulders`;
		const entryStamp = (await db.entries.get(entryId))!.hlc;
		const floor = await floorOf();
		await enqueueAll();
		// The account holds three newer records: the server takes the entry and ignores the defaults
		fake.push(0, {
			accepted: [{ type: "entry", id: entryId, hlc: entryStamp }],
			ignored: [
				{ type: "protocol", id: "standard", hlc: floor },
				{ type: "settings", id: "settings", hlc: floor },
			],
			changes: [
				live(1, "standard", "Edited starter", remoteStamp(-1000)),
				live(2, ID_A, "Account current", remoteStamp(-900)),
				settings(3, ID_A, remoteStamp(-800)),
				{ type: "entry", id: entryId, hlc: entryStamp, deleted: false, data: entry, rev: 4 },
			],
			cursor: 4,
			more: false,
		});
		fake.nothingNewAfter(4);
		harness.start();
		await syncNow();

		// The defaults went out with the floor stamp, so they can't win on the server
		expect(fake.pushes()).toHaveLength(1);
		expect(fake.pushes()[0]!.changes).toMatchObject([
			{ type: "entry", id: entryId, hlc: entryStamp },
			{ type: "protocol", id: "standard", hlc: floor },
			{ type: "settings", id: "settings", hlc: floor },
		]);
		// and locally the account's records replace them
		expect((await getProtocol("standard"))?.name).toBe("Edited starter");
		expect((await db.settings.get("settings"))?.data).toEqual({ currentProtocolId: ID_A });
		expect(await countPending()).toBe(0);
	});

	it("the first sync after joining fails, then ensureStarter runs and a later sync succeeds: no overwrite", async () => {
		fake.pull(0, "network error");
		fake.pull(0, "network error");
		harness.start();
		await syncNow();
		expect(getSyncStatus()).toBe("error");

		await ensureStarter(); // what joining does after the (failed) first sync
		const floor = await floorOf();
		expect((await db.protocols.get("standard"))!.hlc).toBe(floor);
		fake.push(0, {
			accepted: [],
			ignored: [
				{ type: "protocol", id: "standard", hlc: floor },
				{ type: "settings", id: "settings", hlc: floor },
			],
			changes: [
				live(1, "standard", "Edited starter", remoteStamp(-1000)),
				settings(2, "standard", remoteStamp(-900)),
			],
			cursor: 2,
			more: false,
		});
		fake.pull(2, page([], 2));
		await syncNow();

		expect(fake.pushes()[0]!.changes).toMatchObject([
			{ type: "protocol", id: "standard", hlc: floor },
			{ type: "settings", id: "settings", hlc: floor },
		]);
		expect((await getProtocol("standard"))?.name).toBe("Edited starter");
		expect(await countPending()).toBe(0);
	});
});
