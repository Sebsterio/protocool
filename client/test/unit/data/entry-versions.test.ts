// What a save, a Delete and an Undo do when the cell holds another version than the one that was read (#219; M-24, M-17,
// D-3). A version is the record's stamp, so the same text saved again is another version. "Elsewhere" is a second tab on
// the same database; `support/entries.ts` writes there without comparing.
import { db } from "@/data/db.ts";
import { deleteEntry, readEntry, saveEntry } from "@/data/entries.ts";
import { describe, expect, it } from "vitest";

import { TARGET_X, entryData } from "../support/builders.ts";
import { saveEntry as write } from "../support/entries.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";

freshDatabasePerTest();

const DAY = "2026-12-04";
const withNotes = (notes: string) => entryData(DAY, TARGET_X, { notes });
const EMPTY = entryData(DAY, TARGET_X, { details: [], level: null });

const elsewhere = (data: Parameters<typeof write>[2]) => write(DAY, TARGET_X, data, openTab());
const opened = async () => (await readEntry(DAY, TARGET_X)).stamp;
const cell = () => readEntry(DAY, TARGET_X);
/** Everything a write would touch: the record, the outbox and the clock. */
const everything = async () => [
	await db.entries.toArray(),
	await db.outbox.toArray(),
	await db.meta.get("clock"),
];

describe("readEntry", () => {
	it("M-24: gives an entry and its stamp, a tombstone's stamp, and null for no record", async () => {
		expect(await cell()).toEqual({ stamp: null });

		await write(DAY, TARGET_X, withNotes("a"));
		const live = await db.entries.get(`${DAY}:${TARGET_X}`);
		expect(await cell()).toEqual({
			entry: withNotes("a"),
			stamp: { hlc: live?.hlc, deleted: false },
		});

		await write(DAY, TARGET_X, null);
		const tombstone = await db.entries.get(`${DAY}:${TARGET_X}`);
		expect(await cell()).toEqual({ stamp: { hlc: tombstone?.hlc, deleted: true } });
		expect(tombstone?.hlc).not.toBe(live?.hlc);
	});
});

describe("saveEntry", () => {
	it.each([
		["an empty cell", []],
		["an entry", [withNotes("a")]],
		["a deleted entry", [withNotes("a"), null]],
	])(
		"M-24: writes over %s that is as it was read, and returns the new stamp",
		async (_, before) => {
			for (const data of before) await write(DAY, TARGET_X, data);
			const result = await saveEntry(DAY, TARGET_X, withNotes("mine"), await opened());
			expect(await cell()).toEqual({ entry: withNotes("mine"), stamp: await opened() });
			expect(result).toEqual({ status: "written", stamp: await opened() });

			// The returned stamp is good for the next save: the app's own write is no change
			const own = result.status === "written" ? result.stamp : null;
			expect(await saveEntry(DAY, TARGET_X, EMPTY, own)).toMatchObject({
				status: "written",
				stamp: { deleted: true },
			});
		}
	);

	it.each([
		["an entry was changed", [withNotes("a")], [withNotes("b")]],
		["an entry was saved again with the same text", [withNotes("a")], [withNotes("a")]],
		["an entry was changed and changed back", [withNotes("a")], [withNotes("b"), withNotes("a")]],
		["an entry was deleted", [withNotes("a")], [null]],
		["an entry was deleted and created again", [withNotes("a")], [null, withNotes("a")]],
		["an entry was created in an empty cell", [], [withNotes("b")]],
		["an entry was created where one was deleted", [withNotes("a"), null], [withNotes("b")]],
	])(
		"M-24: writes nothing when %s meanwhile, and returns that version",
		async (_, before, after) => {
			for (const data of before) await write(DAY, TARGET_X, data);
			const read = await opened();
			for (const data of after) await elsewhere(data);
			const now = await everything();

			expect(await saveEntry(DAY, TARGET_X, withNotes("mine"), read)).toEqual({
				status: "changed",
				stamp: await opened(),
			});
			expect(await everything()).toEqual(now);
		}
	);

	it("M-24: saving over the returned version writes, unless the entry changed yet again", async () => {
		const read = await opened();
		await elsewhere(withNotes("b"));
		const first = await saveEntry(DAY, TARGET_X, withNotes("mine"), read);
		await elsewhere(withNotes("c"));

		if (first.status !== "changed") throw new Error("expected a change");
		const second = await saveEntry(DAY, TARGET_X, withNotes("mine"), first.stamp);
		expect(second).toEqual({ status: "changed", stamp: await opened() });
		expect((await cell()).entry).toEqual(withNotes("c"));

		if (second.status !== "changed") throw new Error("expected a change");
		await saveEntry(DAY, TARGET_X, withNotes("mine"), second.stamp);
		expect((await cell()).entry).toEqual(withNotes("mine"));
	});

	it("M-24, M-22: an emptied entry that changed meanwhile isn't deleted", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const read = await opened();
		await elsewhere(withNotes("b"));
		expect(await saveEntry(DAY, TARGET_X, EMPTY, read)).toMatchObject({ status: "changed" });
		expect((await cell()).entry).toEqual(withNotes("b"));
	});

	it.each([
		["nothing, whatever a cell that was empty holds by now", [], [withNotes("b")]],
		["nothing, where a deleted entry was created again", [withNotes("a"), null], [withNotes("b")]],
		["nothing, when the emptied entry is already gone", [withNotes("a")], [null]],
	])("M-24, M-22: an empty entry writes %s", async (_, before, after) => {
		for (const data of before) await write(DAY, TARGET_X, data);
		const read = await opened();
		for (const data of after) await elsewhere(data);
		const now = await everything();

		expect(await saveEntry(DAY, TARGET_X, EMPTY, read)).toEqual({ status: "nothing-to-write" });
		expect(await saveEntry(DAY, TARGET_X, null, read)).toEqual({ status: "nothing-to-write" });
		expect(await everything()).toEqual(now);
	});

	it("M-24: of two saves at once over the same version, one writes and the other is told", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const read = await opened();
		const results = await Promise.all([
			saveEntry(DAY, TARGET_X, withNotes("here"), read, db),
			saveEntry(DAY, TARGET_X, withNotes("there"), read, openTab()),
		]);
		expect(results.map((r) => r.status).sort()).toEqual(["changed", "written"]);
		const winner = results[0]?.status === "written" ? "here" : "there";
		expect((await cell()).entry).toEqual(withNotes(winner));
	});
});

describe("deleteEntry", () => {
	it("M-17: deletes the entry as it is now, and returns that version", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		await elsewhere(withNotes("b"));
		const deletion = await deleteEntry(DAY, TARGET_X);
		expect(deletion).toEqual({ entry: withNotes("b"), stamp: await opened() });
		expect(deletion?.stamp).toMatchObject({ deleted: true });
	});

	it("M-17: writes nothing when the entry is already gone", async () => {
		expect(await deleteEntry(DAY, TARGET_X)).toBeNull();
		await write(DAY, TARGET_X, withNotes("a"));
		await elsewhere(null);
		const now = await everything();
		expect(await deleteEntry(DAY, TARGET_X)).toBeNull();
		expect(await everything()).toEqual(now);
	});
});
