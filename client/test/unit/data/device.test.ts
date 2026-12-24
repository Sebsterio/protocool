// Every edit belongs to the data its tab shows (#222). Two Dexie instances on one database play two tabs: the "stale" one
// still shows what the other one has cleared since. Nothing it writes may reach the data that is there now.
import type { AppDatabase } from "@/data/db.ts";
import { db } from "@/data/db.ts";
import {
	WATCH_RETRY_MS,
	holdGeneration,
	isMadeHere,
	readDevice,
	readShownDevice,
	watchDevice,
} from "@/data/device.ts";
import type { SeenDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { deleteEntry, saveEntry } from "@/data/entries.ts";
import { joinDevice, startGuest } from "@/data/local-data.ts";
import { getMeta, getMode } from "@/data/meta.ts";
import {
	addTargetTo,
	deleteTargetFrom,
	duplicateTargetIn,
	hideTargetIn,
	moveTargetIn,
	updateProtocol,
	updateTarget,
} from "@/data/protocol-edits.ts";
import { newTarget } from "@/data/protocol-targets.ts";
import {
	activateLibraryProtocol,
	deleteProtocol,
	duplicateProtocol,
	ensureStarter,
	saveLibraryProtocol,
	setCurrentProtocol,
} from "@/data/protocols.ts";
import type { PublicProtocol } from "@app/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { until } from "../support/async.ts";
import { ID_B, entryData, protocolData } from "../support/builders.ts";
import { restoreEntry } from "../support/entries.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";

freshDatabasePerTest();

const DATE = "2026-12-04";
const ARMS = "standard-arms";
const CLEARED = "Nothing was saved: the data on this device was cleared in another tab.";
const copy: PublicProtocol = {
	...protocolData("Shared"),
	id: ID_B,
	author: "Cy",
	publishedAt: "2026-12-01T00:00:00.000Z",
	allowRepublish: true,
};

/** Everything stored, to compare before and after. */
const contents = async () => Promise.all(db.allTables.map((table) => table.toArray()));

let stale: AppDatabase;
beforeEach(async () => {
	stale = openTab();
	await ensureStarter();
	await joinDevice("ann");
	holdGeneration((await readDevice()).generation, stale);
});
/** `db` is the other tab: Ann logs out there, and Bob signs in. */
const switchAccount = async () => {
	expect(await resetDevice(await readDevice(), "all")).toBe("cleared");
	expect(await joinDevice("bob")).toBe(true);
};

// The starter's ids are the same in every account, so each of these would find its record in Bob's data
const edits: [string, (tab: AppDatabase) => Promise<unknown>][] = [
	["saving an entry", (tab) => saveEntry(DATE, ARMS, entryData(DATE, ARMS), null, tab)],
	["Undo", (tab) => restoreEntry(DATE, ARMS, entryData(DATE, ARMS), null, tab)],
	["deleting an entry", (tab) => deleteEntry(DATE, ARMS, tab)],
	["editing a protocol", (tab) => updateProtocol("standard", { name: "Old draft" }, tab)],
	["editing a target", (tab) => updateTarget("standard", ARMS, { name: "Old draft" }, tab)],
	["adding a target", (tab) => addTargetTo("standard", { ...newTarget("arms"), name: "X" }, tab)],
	["duplicating a target", (tab) => duplicateTargetIn("standard", ARMS, tab)],
	["moving a target", (tab) => moveTargetIn("standard", ARMS, "down", tab)],
	["hiding a target", (tab) => hideTargetIn("standard", ARMS, tab)],
	["deleting a target", (tab) => deleteTargetFrom("standard", ARMS, tab)],
	["duplicating a protocol", (tab) => duplicateProtocol("standard", tab)],
	["deleting a protocol", (tab) => deleteProtocol("standard", tab)],
	["choosing a protocol", (tab) => setCurrentProtocol("standard", tab)],
	["saving a library copy", (tab) => saveLibraryProtocol(copy, tab)],
	["activating a library copy", (tab) => activateLibraryProtocol(copy, tab)],
];

describe("a tab that still shows data another tab has cleared", () => {
	it.each(edits)("#222: %s is refused and changes nothing", async (_, edit) => {
		await switchAccount();
		const before = await contents();
		await expect(edit(stale)).rejects.toThrow(CLEARED);
		expect(await contents()).toEqual(before);
	});

	it("#222: a library import started before the clear is refused, even if the tab shows the new data by then", async () => {
		const saving = saveLibraryProtocol(copy, stale);
		holdGeneration("another-generation", stale); // while the import derives its ids
		await saving;
		expect(await db.protocols.get(ID_B)).toBeDefined(); // it was meant for the data that is still there

		const late = saveLibraryProtocol({ ...copy, id: crypto.randomUUID() }, stale);
		holdGeneration((await readDevice()).generation, stale);
		await expect(late).rejects.toThrow(CLEARED);
	});

	it("#222: it writes again once it shows the new data", async () => {
		await switchAccount();
		holdGeneration((await readDevice()).generation, stale);
		await saveEntry(DATE, ARMS, entryData(DATE, ARMS), null, stale);
		expect(await db.entries.count()).toBe(1);
	});

	it("#222: the starter protocol can be written whatever the tab shows", async () => {
		await switchAccount();
		await expect(ensureStarter(stale)).resolves.toBeUndefined();
	});
});

describe("signing in with a guest's data", () => {
	it("#222: keeps what is open valid: the draft is saved into the account that took the data over", async () => {
		await resetDevice(await readDevice(), "all"); // a guest's device
		holdGeneration((await readDevice()).generation, stale);
		await joinDevice("bob");
		await saveEntry(DATE, ARMS, entryData(DATE, ARMS), null, stale);
		expect(await db.entries.count()).toBe(1);
		expect(await getMeta("accountId")).toBe("bob");
	});
});

describe("choosing guest mode", () => {
	it("#222: is refused once the device holds another account's data", async () => {
		const chosenFor = await readShownDevice(stale);
		await switchAccount();
		await expect(startGuest(chosenFor, stale)).rejects.toThrow(/Nothing was done/);
		await expect(readShownDevice(stale)).rejects.toThrow(/Nothing was done/);
		expect(await getMode()).toBe("account");

		await startGuest(await readDevice(), stale);
		expect(await getMode()).toBe("guest");
	});
});

describe("watchDevice", () => {
	it("A-4, #222: reports a database that can't be read, and goes on once it can", async () => {
		const next = vi.fn();
		const onError = vi.fn();
		stale.close(); // reads fail as they do after a failed open
		const stop = watchDevice(next, onError, stale);
		await until(() => onError.mock.calls.length > 0);
		expect(next).not.toHaveBeenCalled();

		await stale.open();
		await vi.waitFor(() => expect(next).toHaveBeenCalled(), { timeout: 2 * WATCH_RETRY_MS });
		await switchAccount();
		await until(() => next.mock.lastCall?.[0].owner === "bob");
		stop();
	});

	it("#222: tells each tab when the data or its owner changes, and which tab made the data", async () => {
		const seen: SeenDevice[] = [];
		const stop = watchDevice((device) => seen.push(device), vi.fn(), stale);
		await until(() => seen.length === 1);
		expect(seen[0]?.owner).toBe("ann");

		await switchAccount();
		await until(() => seen.at(-1)?.owner === "bob");
		const generation = seen.at(-1)?.generation ?? "";
		expect(generation).not.toBe(seen[0]?.generation);
		expect(isMadeHere(generation, db)).toBe(true);
		expect(isMadeHere(generation, stale)).toBe(false);
		stop();
	});
});
