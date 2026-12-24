// What a save, a Delete and an Undo do when the cell holds another version than the one that was read (#219; M-24, M-17,
// D-3). A version is the record's stamp, so the same text saved again is another version. "Elsewhere" is a second tab on
// the same database; `support/entries.ts` writes there without comparing.
import { db } from "@/data/db.ts";
import { deleteEntry, readEntry, restoreEntries, saveEntry, updateEntry } from "@/data/entries.ts";
import { describe, expect, it } from "vitest";

import { TARGET_X, entryData } from "../support/builders.ts";
import { restoreEntry, saveEntry as write } from "../support/entries.ts";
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
			const replaced = before.at(-1) ?? undefined;
			expect(result).toEqual({ status: "written", stamp: await opened(), replaced });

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

	it.each([
		["no record, then a deleted entry", [], [withNotes("b"), null]],
		["a deleted entry, then another one", [withNotes("a"), null], [withNotes("b"), null]],
		["a deleted entry, then no record", [withNotes("a"), null], "cleared"],
	] as const)(
		"M-24: writes over a cell that was empty and is empty: %s",
		async (_, before, after) => {
			for (const data of before) await write(DAY, TARGET_X, data);
			const read = await opened();
			if (after === "cleared") await db.entries.clear();
			else for (const data of after) await elsewhere(data);
			expect((await opened())?.hlc).not.toBe(read?.hlc);

			expect(await saveEntry(DAY, TARGET_X, withNotes("mine"), read)).toEqual({
				status: "written",
				stamp: await opened(),
			});
			expect((await cell()).entry).toEqual(withNotes("mine"));
		}
	);

	it("D-6: returns the entry that it really replaced, not the one that was opened", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const read = await opened();
		await elsewhere(withNotes("b"));
		const first = await saveEntry(DAY, TARGET_X, withNotes("mine"), read);
		if (first.status !== "changed") throw new Error("expected a change");
		expect(await saveEntry(DAY, TARGET_X, withNotes("mine"), first.stamp)).toMatchObject({
			replaced: withNotes("b"),
		});
	});
});

describe("Two tabs at once", () => {
	it.each([
		["M-24: of two saves", saveEntry],
		["M-17, D-6: of two Undos", restoreEntry],
	])("%s over the same version, one writes and the other is told", async (_, save) => {
		await write(DAY, TARGET_X, withNotes("a"));
		// Open before the race: a tab opens at its first use, and would otherwise come too late to overlap
		const tab = openTab();
		const read = (await readEntry(DAY, TARGET_X, tab)).stamp;
		const results = await Promise.all([
			save(DAY, TARGET_X, withNotes("here"), read, db),
			save(DAY, TARGET_X, withNotes("there"), read, tab),
		]);
		expect(results.map((r) => r.status).sort()).toEqual(["changed", "written"]);
		const winner = results[0]?.status === "written" ? "here" : "there";
		expect((await cell()).entry).toEqual(withNotes(winner));
	});
});

describe("restoreEntries", () => {
	it("M-17: puts the deleted entry back over its own deletion", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const deletion = await deleteEntry(DAY, TARGET_X);
		const result = await restoreEntry(DAY, TARGET_X, deletion!.entry, deletion!.stamp);
		expect(result).toEqual({
			status: "written",
			cells: [{ date: DAY, targetId: TARGET_X, entry: withNotes("a"), stamp: await opened() }],
		});
		expect((await cell()).entry).toEqual(withNotes("a"));
	});

	it.each([
		["an entry was saved", [withNotes("b")]],
		["an entry was saved and deleted", [withNotes("b"), null]],
	])("M-17: writes nothing when %s there since", async (_, after) => {
		await write(DAY, TARGET_X, withNotes("a"));
		const deletion = await deleteEntry(DAY, TARGET_X);
		for (const data of after) await elsewhere(data);
		const now = await everything();
		expect(await restoreEntry(DAY, TARGET_X, deletion!.entry, deletion!.stamp)).toEqual({
			status: "changed",
		});
		expect(await everything()).toEqual(now);
	});

	it("M-17, D-6: empties a cell that was empty before, unless that write was replaced", async () => {
		const copy = await saveEntry(DAY, TARGET_X, withNotes("copy"), null);
		if (copy.status !== "written") throw new Error("expected a write");
		expect(await restoreEntry(DAY, TARGET_X, null, copy.stamp)).toMatchObject({
			status: "written",
		});
		expect((await cell()).entry).toBeUndefined();
		expect(await restoreEntry(DAY, TARGET_X, null, copy.stamp)).toMatchObject({
			status: "changed",
		});
	});

	it("D-8: restores both cells of a move", async () => {
		const OTHER = "2026-12-05";
		await write(DAY, TARGET_X, withNotes("a"));
		const move = async () => {
			const moved = await saveEntry(OTHER, TARGET_X, { ...withNotes("a"), date: OTHER }, null);
			const deletion = await deleteEntry(DAY, TARGET_X);
			if (moved.status !== "written" || !deletion) throw new Error("expected a move");
			return [
				{ date: OTHER, targetId: TARGET_X, entry: null, stamp: moved.stamp },
				{ date: DAY, targetId: TARGET_X, ...deletion },
			];
		};
		expect(await restoreEntries(await move())).toMatchObject({
			status: "written",
			cells: [{ date: OTHER, entry: null }, { date: DAY }],
		});
		expect((await cell()).entry).toEqual(withNotes("a"));
		const { stamp } = await readEntry(OTHER, TARGET_X);
		expect(stamp?.deleted).toBe(true);
	});

	it("D-8: writes neither cell when the last one has changed since", async () => {
		const OTHER = "2026-12-05";
		const copy = await saveEntry(OTHER, TARGET_X, { ...withNotes("a"), date: OTHER }, null);
		await write(DAY, TARGET_X, withNotes("a"));
		const deletion = await deleteEntry(DAY, TARGET_X);
		await elsewhere(withNotes("newer"));
		const now = await everything();
		if (copy.status !== "written") throw new Error("expected a write");
		expect(
			await restoreEntries([
				{ date: OTHER, targetId: TARGET_X, entry: null, stamp: copy.stamp },
				{ date: DAY, targetId: TARGET_X, ...deletion! },
			])
		).toEqual({ status: "changed" });
		expect(await everything()).toEqual(now);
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

describe("updateEntry", () => {
	it("Q-11: changes the entry as it is now; what it replaced and its stamp are good for Undo", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		await elsewhere(withNotes("b"));
		const result = await updateEntry(DAY, TARGET_X, (entry) => ({
			...entry,
			notes: `${entry.notes}, changed`,
		}));
		expect(result).toEqual({
			status: "written",
			stamp: await opened(),
			replaced: withNotes("b"),
		});
		expect((await cell()).entry).toEqual(withNotes("b, changed"));

		if (result.status !== "written") throw new Error("Nothing was written");
		await restoreEntry(DAY, TARGET_X, result.replaced ?? null, result.stamp);
		expect((await cell()).entry).toEqual(withNotes("b"));
	});

	it("Q-11: gets an entry that holds nothing for an empty cell", async () => {
		const result = await updateEntry(DAY, TARGET_X, (entry) => {
			expect(entry).toEqual(EMPTY);
			return withNotes("new");
		});
		expect(result).toEqual({ status: "written", stamp: await opened(), replaced: undefined });
		expect((await cell()).entry).toEqual(withNotes("new"));
	});

	it("M-22: an entry left empty is deleted", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		await updateEntry(DAY, TARGET_X, () => EMPTY);
		expect(await cell()).toEqual({ stamp: { hlc: expect.any(String), deleted: true } });
	});

	it("M-22, Q-11: writes nothing for no change, or when an empty cell stays empty", async () => {
		const before = await everything();
		expect(await updateEntry(DAY, TARGET_X, () => EMPTY)).toEqual({ status: "nothing-to-write" });
		expect(await updateEntry(DAY, TARGET_X, () => null)).toEqual({ status: "nothing-to-write" });
		expect(await everything()).toEqual(before);
	});
});
