// M4 step 10 (#96): local data housekeeping: clearing everything (logout, account deletion), queueing every record
// (sign-in), the mode and cursor in meta, and removing the old redux-persist keys.
//
// Contract these tests fix:
//   @/sync/sync-service.ts  clearLocalData(device, agreed): Promise<ClearResult>   empties every table and writes the
//                                                                        starter protocol and settings again, in one
//                                                                        transaction, only while the device holds that
//                                                                        data and no other unsent change
//                         leaveGuestMode(device): Promise<void>          the same, only in guest mode; otherwise it
//                                                                        throws and writes nothing
//   @/data/local-data.ts  enqueueAll(database = db): Promise<void>       one outbox entry per protocol, entry and
//                                                                        settings record (tombstones too), each with the
//                                                                        record's own stamp (no new stamps), and the cursor
//                                                                        reset to 0, in one transaction
//                         removeLegacyStorage(storage = localStorage): void   removes `persist:root` and `persist:programs` (the 2020 app's keys)
//   @/data/meta.ts        getMode(database = db): Promise<"guest" | "account" | undefined>; setMode(mode, database = db)
//                         getCursor(database = db): Promise<number> (0 when never stored); setCursor(n, database = db)
//                         countPending(database = db): Promise<number> (the outbox size)
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { enqueueAll, joinDevice, removeLegacyStorage } from "@/data/local-data.ts";
import {
	countPending,
	getCursor,
	getMeta,
	getMode,
	getNode,
	listPending,
	setCursor,
	setMeta,
	setMode,
} from "@/data/meta.ts";
import { deleteProtocol, ensureStarter, setCurrentProtocol } from "@/data/protocols.ts";
import { starterProtocol } from "@/data/starter-protocol.ts";
import { clearLocalData, leaveGuestMode } from "@/sync/sync-service.ts";
import { describe, expect, it, vi } from "vitest";

import { ID_A, ID_B, TARGET_X, entryData, protocolData } from "../support/builders.ts";
import { clearDevice } from "../support/clear-device.ts";
import { saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";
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
		await deleteProtocol(ID_B); // its target is archived
		expect(await db.archivedTargets.count()).toBe(1);
		await clearDevice();
		expect(await db.archivedTargets.count()).toBe(0);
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
		await clearDevice();
		const keys = (await db.outbox.toArray()).map((e) => e.key).sort();
		expect(keys.every((k) => ["protocol:standard", "settings:settings"].includes(k))).toBe(true);
	});

	it("empties meta: no mode (the start screen shows again) and the cursor is back to 0", async () => {
		await populate();
		await clearDevice();
		expect(await getMode()).toBeUndefined();
		expect(await getCursor()).toBe(0);
		expect(await db.meta.get("mode")).toBeUndefined();
	});

	it("leaves a database that works: the next write is stamped and queued", async () => {
		await populate();
		await clearDevice();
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
			await leaveGuestMode({ ...(await readDevice()), owner });
			expect((await db.protocols.toArray()).map((p) => p.id)).toEqual(["standard"]);
			expect(await db.entries.count()).toBe(0);
			expect(await getMode()).toBeUndefined();
			expect(await getMeta("accountId")).toBeUndefined();
		}
	);

	it("A-9: deletes nothing when the device has left guest mode meanwhile", async () => {
		await asGuest();
		const device = await readDevice();
		await setMode("account");
		await expect(leaveGuestMode(device)).rejects.toThrow("Nothing was deleted");
		await expectKept();
	});

	it("A-9: deletes nothing when the device holds an account the user wasn't told about", async () => {
		await asGuest("u1");
		const device = await readDevice();
		await expect(leaveGuestMode({ ...device, owner: undefined })).rejects.toThrow(
			"Nothing was deleted"
		);
		await expect(leaveGuestMode({ ...device, owner: "u2" })).rejects.toThrow("Nothing was deleted");
		await expectKept();
	});

	it("A-9: a failure while the starter is written keeps everything", async () => {
		await asGuest();
		const device = await readDevice();
		const failed = vi.spyOn(db.protocols, "put").mockRejectedValueOnce(new Error("disk"));
		await expect(leaveGuestMode(device)).rejects.toThrow("disk");
		failed.mockRestore();
		await expectKept();
		expect(await getMode()).toBe("guest");
	});
});

// Another tab can change what the device holds between a question to the user and the clear (#222)
describe("a clear is only for the data and the losses the user agreed to", () => {
	it("#222: leaves the data that another tab's account change has put there since", async () => {
		await populate();
		await setMeta("accountId", "u1");
		const device = await readDevice();
		const unsent = await listPending();
		await clearDevice(); // another tab: logged out, then signed in as u2
		await joinDevice("u2");
		await saveProtocol(ID_B, protocolData("Theirs"));

		expect(await clearLocalData(device, unsent)).toBe("replaced");
		expect(await clearLocalData(device, "all")).toBe("replaced");
		expect(await db.protocols.get(ID_B)).toBeDefined();
		expect(await getMeta("accountId")).toBe("u2");
	});

	it("#222: the same account's data, cleared and joined again since, counts as other data", async () => {
		await populate();
		await setMeta("accountId", "u1");
		const device = await readDevice();
		await clearDevice();
		await joinDevice("u1");
		expect(await clearLocalData(device, "all")).toBe("replaced");
		expect(await getMeta("accountId")).toBe("u1");
	});

	it("#222: keeps everything when another tab saved a change after the unsent ones were counted", async () => {
		await populate();
		const other = openTab();
		const device = await readDevice();
		const agreed = await listPending();
		// The same number of changes: this one replaces the entry's earlier one
		await saveEntry("2026-12-04", TARGET_X, null, other);
		expect(await countPending()).toBe(agreed.length);

		expect(await clearLocalData(device, agreed)).toBe("more-unsent");
		expect(await db.protocols.get(ID_A)).toBeDefined();
		expect(await clearLocalData(device, await listPending())).toBe("cleared");
	});

	it("#222: changes that were sent since they were counted don't stop it", async () => {
		await populate();
		const device = await readDevice();
		const agreed = await listPending();
		await db.outbox.clear();
		expect(await clearLocalData(device, agreed)).toBe("cleared");
		expect(await db.protocols.get(ID_A)).toBeUndefined();
	});

	it("#222: a failure while the starter is written keeps everything", async () => {
		await populate();
		const device = await readDevice();
		const failed = vi.spyOn(db.protocols, "put").mockRejectedValueOnce(new Error("disk"));
		await expect(clearLocalData(device, "all")).rejects.toThrow("disk");
		failed.mockRestore();
		expect(await db.protocols.get(ID_A)).toBeDefined();
		expect(await readDevice()).toEqual(device);
	});
});

describe("joinDevice", () => {
	it("#222: gives a guest's data to the account and queues it; the data stays the same generation", async () => {
		await populate();
		await setMode("guest");
		await db.outbox.clear();
		const { generation } = await readDevice();
		expect(await joinDevice("u1")).toBe(true);
		expect(await readDevice()).toEqual({ generation, owner: "u1" });
		expect(await getMode()).toBe("account");
		expect(await getCursor()).toBe(0);
		expect(await db.outbox.get(`protocol:${ID_A}`)).toBeDefined();
	});

	it("#222: of two tabs that sign in at once, one takes the guest's data and the other changes nothing", async () => {
		await populate();
		const other = openTab();
		const joined = await Promise.all([joinDevice("u1"), joinDevice("u2", other)]);
		expect(joined.filter(Boolean)).toHaveLength(1);
		expect(await getMeta("accountId")).toBe(joined[0] ? "u1" : "u2");
	});

	it("#222: refuses another account's data and changes nothing", async () => {
		await populate();
		await setMeta("accountId", "u1");
		await setMode("guest");
		await db.outbox.clear();
		expect(await joinDevice("u2")).toBe(false);
		expect(await getMeta("accountId")).toBe("u1");
		expect(await getMode()).toBe("guest");
		expect(await countPending()).toBe(0);
		expect(await getCursor()).toBe(9);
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

	it("ADR 0039: queues archived targets, so a guest's reach the account at sign-up", async () => {
		await populate();
		await deleteProtocol(ID_A);
		await db.outbox.clear();
		await enqueueAll();
		const record = (await db.archivedTargets.get(TARGET_X))!;
		expect(await db.outbox.get(`archivedTarget:${TARGET_X}`)).toEqual({
			key: `archivedTarget:${TARGET_X}`,
			type: "archivedTarget",
			id: TARGET_X,
			hlc: record.hlc,
		});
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

	it("A-4: works when the browser refuses its storage", () => {
		const storage = vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
			throw new DOMException("Access is denied", "SecurityError");
		});
		expect(() => removeLegacyStorage()).not.toThrow();
		storage.mockRestore();
	});
});
