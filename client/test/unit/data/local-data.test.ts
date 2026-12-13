// M4 step 10 (#96): local data housekeeping: clearing everything (logout, account deletion), queueing every record
// (sign-in), the mode and cursor in meta, and removing the old redux-persist keys.
//
// Contract these tests fix:
//   @/sync/sync-service.ts  clearLocalData(): Promise<void>             empties every table, then writes the starter
//                                                                        protocol and settings again (ensureStarter)
//                                  leaveGuestMode(owner): Promise<void>   the same in one transaction, only in guest
//                                                                        mode with that owner; otherwise it throws and
//                                                                        writes nothing
//   @/data/local-data.ts  enqueueAll(database = db): Promise<void>       one outbox entry per protocol, entry and
//                                                                        settings record (tombstones too), each with the
//                                                                        record's own stamp (no new stamps), and the cursor
//                                                                        reset to 0, in one transaction
//                         removeLegacyStorage(storage = localStorage): void   removes `persist:root` and `persist:programs` (the 2020 app's keys)
//   @/data/meta.ts        getMode(database = db): Promise<"guest" | "account" | undefined>; setMode(mode, database = db)
//                         getCursor(database = db): Promise<number> (0 when never stored); setCursor(n, database = db)
//                         countPending(database = db): Promise<number> (the outbox size)
import { db } from "@/data/db.ts";
import { enqueueAll, removeLegacyStorage } from "@/data/local-data.ts";
import {
	countPending,
	getCursor,
	getMeta,
	getMode,
	getNode,
	setCursor,
	setMeta,
	setMode,
} from "@/data/meta.ts";
import { deleteProtocol, ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { clearLocalData, leaveGuestMode } from "@/sync/sync-service.ts";
import { describe, expect, it, vi } from "vitest";

import { ID_A, ID_B, TARGET_X, entryData, protocolData } from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

const populate = async () => {
	await ensureStarter();
	await saveProtocol(ID_A, protocolData("Mine"));
	await setCurrentProtocol(ID_A);
	await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
	await setMode("account");
	await setCursor(9);
};

describe("clearLocalData", () => {
	it("removes every protocol, entry and tombstone of the user, and the starter protocol is written again", async () => {
		await populate();
		await saveProtocol(ID_B, protocolData("Gone"));
		await deleteProtocol(ID_B);
		await clearLocalData();
		expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
		expect(await db.protocols.get("standard")).toMatchObject({
			deleted: false,
			data: starterProtocol,
		});
		expect(await db.entries.count()).toBe(0);
		expect((await db.settings.toArray()).map((s) => s.data)).toEqual([
			{ currentProtocolId: "standard" },
		]);
	});

	it("empties the outbox of old changes (only the fresh starter's entries may be queued)", async () => {
		await populate();
		await clearLocalData();
		const keys = (await db.outbox.toArray()).map((e) => e.key).sort();
		expect(keys.every((k) => ["protocol:standard", "settings:settings"].includes(k))).toBe(true);
	});

	it("empties meta: no mode (the start screen shows again) and the cursor is back to 0", async () => {
		await populate();
		await clearLocalData();
		expect(await getMode()).toBeUndefined();
		expect(await getCursor()).toBe(0);
		expect(await db.meta.get("mode")).toBeUndefined();
	});

	it("leaves a database that works: the next write is stamped and queued", async () => {
		await populate();
		await clearLocalData();
		await saveProtocol(ID_A, protocolData("New"));
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeDefined();
		expect(await getNode()).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe("leaveGuestMode", () => {
	const asGuest = async (owner?: string) => {
		await populate();
		await setMode("guest");
		if (owner) await setMeta("accountId", owner);
	};
	const expectKept = async () => {
		expect(await db.entries.count()).toBe(1);
		expect(await db.protocols.get(ID_A)).toBeDefined();
	};

	it.each([undefined, "u1"])(
		"A-9: deletes everything and writes the starter again (owner: %s)",
		async (owner) => {
			await asGuest(owner);
			await leaveGuestMode(owner);
			expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
			expect(await db.entries.count()).toBe(0);
			expect(await getMode()).toBeUndefined();
			expect(await getMeta("accountId")).toBeUndefined();
		}
	);

	it("A-9: deletes nothing when the device has left guest mode meanwhile", async () => {
		await asGuest();
		await setMode("account");
		await expect(leaveGuestMode(undefined)).rejects.toThrow("Nothing was deleted");
		await expectKept();
	});

	it("A-9: deletes nothing when the device holds an account the user wasn't told about", async () => {
		await asGuest("u1");
		await expect(leaveGuestMode(undefined)).rejects.toThrow("Nothing was deleted");
		await expect(leaveGuestMode("u2")).rejects.toThrow("Nothing was deleted");
		await expectKept();
	});

	it("A-9: a failure while the starter is written keeps everything", async () => {
		await asGuest();
		const failed = vi.spyOn(db.protocols, "put").mockRejectedValueOnce(new Error("disk"));
		await expect(leaveGuestMode(undefined)).rejects.toThrow("disk");
		failed.mockRestore();
		await expectKept();
		expect(await getMode()).toBe("guest");
	});
});

describe("enqueueAll", () => {
	it("queues every protocol, entry and settings record with the record's own stamp", async () => {
		await populate();
		await saveEntry("2026-12-03", TARGET_X, entryData("2026-12-03", TARGET_X));
		await db.outbox.clear(); // as if everything had been sent earlier
		await enqueueAll();
		const entries = await db.outbox.orderBy("key").toArray();
		expect(entries.map((e) => e.key)).toEqual([
			`entry:2026-12-03:${TARGET_X}`,
			`entry:2026-12-04:${TARGET_X}`,
			`protocol:${ID_A}`,
			"protocol:standard",
			"settings:settings",
		]);
		const stamps = new Map<string, string>([
			...(await db.protocols.toArray()).map((r): [string, string] => [`protocol:${r.id}`, r.hlc]),
			...(await db.entries.toArray()).map((r): [string, string] => [`entry:${r.id}`, r.hlc]),
			...(await db.settings.toArray()).map((r): [string, string] => [`settings:${r.id}`, r.hlc]),
		]);
		for (const entry of entries) {
			expect(entry.hlc).toBe(stamps.get(entry.key));
			expect(entry.type).toBe(entry.key.split(":")[0]);
			expect(`${entry.type}:${entry.id}`).toBe(entry.key);
		}
	});

	it("queues tombstones too, so a deletion made before sign-in reaches the server", async () => {
		await populate();
		await saveEntry("2026-12-04", TARGET_X, null);
		await db.outbox.clear();
		await enqueueAll();
		const tombstone = (await db.entries.toArray())[0]!;
		expect((await db.outbox.get(`entry:2026-12-04:${TARGET_X}`))?.hlc).toBe(tombstone.hlc);
	});

	it("resets the cursor to 0", async () => {
		await populate();
		expect(await getCursor()).toBe(9);
		await enqueueAll();
		expect(await getCursor()).toBe(0);
	});

	it("does not change the records or the clock", async () => {
		await populate();
		const protocols = await db.protocols.toArray();
		const clock = (await db.meta.get("clock"))?.value;
		await enqueueAll();
		expect(await db.protocols.toArray()).toEqual(protocols);
		expect((await db.meta.get("clock"))?.value).toBe(clock);
	});
});

describe("mode, cursor and pending count in meta", () => {
	it("the mode is absent before the start screen, then local or account", async () => {
		expect(await getMode()).toBeUndefined();
		await setMode("guest");
		expect(await getMode()).toBe("guest");
		await setMode("account");
		expect(await getMode()).toBe("account");
	});

	it("the cursor is 0 until stored", async () => {
		expect(await getCursor()).toBe(0);
		await setCursor(42);
		expect(await getCursor()).toBe(42);
		expect((await db.meta.get("cursor"))?.value).toBe(42);
	});

	it("the pending count is the number of outbox entries", async () => {
		expect(await countPending()).toBe(0);
		await saveProtocol(ID_A, protocolData("A"));
		await saveProtocol(ID_B, protocolData("B"));
		await saveProtocol(ID_A, protocolData("A2"));
		expect(await countPending()).toBe(2);
	});
});

describe("removeLegacyStorage", () => {
	it("removes the old redux-persist keys and leaves other keys alone (ADR 0013: no migration)", () => {
		localStorage.setItem("persist:root", "{}");
		localStorage.setItem("persist:programs", "{}");
		localStorage.setItem("theme", "dark");
		removeLegacyStorage();
		expect(localStorage.getItem("persist:root")).toBeNull();
		expect(localStorage.getItem("persist:programs")).toBeNull();
		expect(localStorage.getItem("theme")).toBe("dark");
		localStorage.clear();
	});

	it("works when the keys are not there", () => {
		expect(() => removeLegacyStorage()).not.toThrow();
	});
});
