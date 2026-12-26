// The Entry modal's edits that a page couldn't store before it went away (#437; spec: tracker.md, M-30, A-22). The modal's
// side is in test/component/entry-autosave.test.jsx, and a real reload in test/e2e/entries.spec.js.
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { partsOf } from "@/data/entry-utils.ts";
import type { EntryParts } from "@/data/entry-utils.ts";
import { keepUnsaved, newUnsavedKey, recoverUnsaved } from "@/data/unsaved-edits.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TARGET_X, entryData } from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";

freshDatabasePerTest();
beforeEach(() => localStorage.clear());

const DAY = "2026-12-04";
const LEVEL = { intensity: 2, recovery: 1, done: true };
const BEFORE = entryData(DAY, TARGET_X, { notes: "before", level: LEVEL });
const kept = () => Object.keys(localStorage);
const cell = () => getEntry(DAY, TARGET_X);

/** What a modal over `BEFORE` leaves behind. */
async function leave(edits: Partial<EntryParts>, expected = partsOf(BEFORE)) {
	const { generation } = await readDevice();
	keepUnsaved(newUnsavedKey(), { date: DAY, targetId: TARGET_X, generation, edits, expected });
}

describe("recoverUnsaved", () => {
	it("#437: stores only the edited part, queues it for the sync, and does it once", async () => {
		await saveEntry(DAY, TARGET_X, BEFORE);
		await leave({ notes: "typed" });
		await db.outbox.clear();
		await recoverUnsaved();
		expect(await cell()).toEqual({ ...BEFORE, notes: "typed" });
		expect(await db.outbox.count()).toBe(1);
		expect(kept()).toEqual([]);
	});

	it("#437: makes an entry in an empty cell, and deletes one that the edits emptied", async () => {
		await leave({ notes: "typed" }, partsOf(undefined));
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "typed", details: [], level: null });
		await leave({ notes: "" }, { details: [], level: null, notes: "typed" });
		await recoverUnsaved();
		expect(await cell()).toBeUndefined();
	});

	it("#437: writes nothing when the database write got through after all", async () => {
		await saveEntry(DAY, TARGET_X, { ...BEFORE, notes: "typed" });
		await leave({ notes: "typed" });
		await db.outbox.clear();
		await recoverUnsaved();
		expect(await db.outbox.count()).toBe(0);
		expect(kept()).toEqual([]);
	});

	it.each([
		["notes", { notes: "typed" }, { notes: "newer" }],
		["level", { level: { ...LEVEL, intensity: 3 } }, { level: { ...LEVEL, intensity: 1 } }],
	])("#437, A-22: leaves %s that changed since as they are", async (_, edits, newer) => {
		await saveEntry(DAY, TARGET_X, { ...BEFORE, ...newer });
		await leave(edits);
		await recoverUnsaved();
		expect(await cell()).toEqual({ ...BEFORE, ...newer });
		expect(kept()).toEqual([]);
	});

	it("#437: keeps the edits of two tabs that closed together", async () => {
		await saveEntry(DAY, TARGET_X, BEFORE);
		await leave({ notes: "typed" });
		await leave({ level: { ...LEVEL, intensity: 3 } });
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "typed", level: { intensity: 3 } });
	});

	it("#437, #222: never writes into other data, and clearing the device forgets them", async () => {
		await leave({ notes: "typed" }, partsOf(undefined));
		const text = localStorage.getItem(kept()[0]!)!;
		await resetDevice(await readDevice(), "all");
		expect(kept()).toEqual([]);

		localStorage.setItem(newUnsavedKey(), text); // from a tab that hadn't noticed yet
		await recoverUnsaved();
		expect(await cell()).toBeUndefined();
		expect(kept()).toEqual([]);
	});

	it("#437: keeps them for the next start when the database fails", async () => {
		await leave({ notes: "typed" }, partsOf(undefined));
		const fail = vi.spyOn(db.outbox, "put").mockRejectedValue(new Error("disk full"));
		await expect(recoverUnsaved()).rejects.toThrow("disk full");
		fail.mockRestore();
		expect(kept()).toHaveLength(1);
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "typed" });
	});

	it.each(["{", "null", "[]", '{"date":"2026-12-04"}'])("#437: drops %s", async (text) => {
		localStorage.setItem(newUnsavedKey(), text);
		await recoverUnsaved();
		expect(kept()).toEqual([]);
	});
});
