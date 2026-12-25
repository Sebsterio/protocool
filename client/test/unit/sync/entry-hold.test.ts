// The hold on the entry that the user edits (spec: tracker.md, M-29): its change isn't sent, everything else is, and sync
// goes on receiving. The Web Locks API, which jsdom lacks, is a small stand-in here; test/e2e/entries.spec.js uses the
// browser's.
import { countPending } from "@/data/meta.ts";
import { getProtocol } from "@/data/protocols.ts";
import { heldEntries, lockEntry } from "@/sync/entry-locks.ts";
import { HOLD_IDLE_MS, holdEntry, syncNow } from "@/sync/sync-service.ts";
import type { PulledChange } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { flushIo, until } from "../support/async.ts";
import { ID_A, ID_B, TARGET_X, entryData, protocolData, remoteStamp } from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { fakeSyncServer, page, storedFrom } from "../support/fake-sync-server.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";
import { syncHarness } from "../support/sync-harness.ts";

freshDatabasePerTest();
const fake = fakeSyncServer();
const harness = syncHarness();
afterEach(() => vi.useRealTimers());

const DAY = "2026-12-04";
const ENTRY = `${DAY}:${TARGET_X}`;
const pushedIds = () => fake.pushes().map((r) => r.changes.map((c) => c.id));

describe("holdEntry", () => {
	it("M-29: holds back only the open entry, still receives, and sends it when released", async () => {
		await saveEntry(DAY, TARGET_X, entryData(DAY, TARGET_X, { notes: "mine" }));
		await saveProtocol(ID_A, protocolData("A"));
		const hold = holdEntry(DAY, TARGET_X);
		fake.push(0, storedFrom(1));
		const theirs: PulledChange = {
			type: "protocol",
			id: ID_B,
			hlc: remoteStamp(0, 1),
			deleted: false,
			data: protocolData("Theirs"),
			rev: 2,
		};
		fake.pull(1, page([theirs], 2));
		fake.nothingNewAfter(2);
		harness.start();
		await syncNow();
		expect(pushedIds()).toEqual([[ID_A]]);
		expect(await countPending()).toBe(1); // still counted as unsent (T-11)
		expect((await getProtocol(ID_B))?.name).toBe("Theirs");

		fake.push(2, storedFrom(3));
		fake.nothingNewAfter(3);
		hold.release();
		await until(() => fake.pushes().length === 2);
		expect(pushedIds()[1]).toEqual([ENTRY]);
		await until(async () => (await countPending()) === 0);
		expect((await getEntry(DAY, TARGET_X))?.notes).toBe("mine");
	});

	it("M-29: ends after 30 seconds without input, and the next input starts it again", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const hold = holdEntry(DAY, TARGET_X);
		vi.advanceTimersByTime(HOLD_IDLE_MS - 1);
		hold.touch();
		vi.advanceTimersByTime(HOLD_IDLE_MS - 1);
		expect(await heldEntries()).toEqual(new Set([ENTRY]));
		vi.advanceTimersByTime(1);
		expect(await heldEntries()).toEqual(new Set());
		hold.touch();
		expect(await heldEntries()).toEqual(new Set([ENTRY]));
		hold.release();
		expect(await heldEntries()).toEqual(new Set());
	});

	it("M-29: the sync before a logout sends the held entry too, and the next ones don't", async () => {
		await saveEntry(DAY, TARGET_X, entryData(DAY, TARGET_X, { notes: "mine" }));
		const hold = holdEntry(DAY, TARGET_X);
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		expect(pushedIds()).toEqual([]);
		fake.push(0, storedFrom(1));
		fake.nothingNewAfter(1);
		await syncNow({ withHeld: true });
		expect(pushedIds()).toEqual([[ENTRY]]);
		await saveEntry(DAY, TARGET_X, entryData(DAY, TARGET_X, { notes: "more" }));
		await syncNow();
		expect(pushedIds()).toEqual([[ENTRY]]);
		hold.release();
		fake.push(1, storedFrom(2));
		fake.nothingNewAfter(2);
		await until(() => fake.pushes().length === 2);
	});

	it("M-29: a release when nothing is held starts no sync", async () => {
		fake.nothingNewAfter(0);
		harness.start();
		await syncNow();
		const hold = holdEntry(DAY, TARGET_X);
		hold.release();
		await until(() => fake.requests.length === 3);
		await flushIo();
		hold.release();
		await flushIo();
		expect(fake.requests).toHaveLength(3);
	});
});

describe("across tabs", () => {
	/** What every tab of the browser sees. */
	const fakeLocks = () => {
		const held: { name: string }[] = [];
		return {
			held,
			request: async (name: string, _options: LockOptions, callback: () => Promise<void>) => {
				const lock = { name };
				held.push(lock);
				await callback();
				held.splice(held.indexOf(lock), 1);
			},
			query: async () => ({ held: [...held] }),
		};
	};
	afterEach(() => vi.unstubAllGlobals());

	it("M-29: another tab's hold counts, and this tab's is over for the others once released", async () => {
		const locks = fakeLocks();
		vi.stubGlobal("navigator", { locks });
		const release = lockEntry(ENTRY);
		expect(locks.held).toHaveLength(1);
		await release();
		expect(locks.held).toHaveLength(0);

		// Another tab: only the browser knows of it. Other locks are none of ours
		locks.held.push({ name: `protocool:editing:${ENTRY}` }, { name: "something else" });
		expect(await heldEntries()).toEqual(new Set([ENTRY]));
	});

	it("M-29: an entry held twice stays held until both holds end", async () => {
		const first = lockEntry(ENTRY);
		const second = lockEntry(ENTRY);
		await first();
		expect(await heldEntries()).toEqual(new Set([ENTRY]));
		await second();
		expect(await heldEntries()).toEqual(new Set());
	});

	it("M-29: without the API, or when it refuses, this tab still holds its own", async () => {
		const refuse = () => Promise.reject(new Error("no locks here"));
		vi.stubGlobal("navigator", { locks: { request: refuse, query: refuse } });
		const release = lockEntry(ENTRY);
		expect(await heldEntries()).toEqual(new Set([ENTRY]));
		await release();
		expect(await heldEntries()).toEqual(new Set());
	});
});
