// What an edit, a Delete and an Undo do when the cell holds another version than the one that was read (#219; M-24, M-17,
// D-3). A version is the record's stamp, so the same text saved again is another version. "Elsewhere" is a second tab on
// the same database; `support/entries.ts` writes there without comparing.
import { db } from "@/data/db.ts";
import {
	deleteEntry,
	readEntry,
	restoreEntries,
	updateEntry,
	updateEntryParts,
} from "@/data/entries.ts";
import { partsOf } from "@/data/entry-utils.ts";
import type { EntryParts } from "@/data/entry-utils.ts";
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

describe("updateEntryParts", () => {
	const LINES = [{ values: { reps: 5 }, done: true }];
	const LEVEL = { intensity: 7, recovery: 2, done: true };
	const EMPTY_PARTS: EntryParts = { details: [], level: null, notes: "" };
	const read = async () => partsOf((await cell()).entry);
	const update = (edits: Partial<EntryParts>, expected: EntryParts) =>
		updateEntryParts({ date: DAY, targetId: TARGET_X }, edits, expected);

	it("M-30: writes only the edited part, over the entry as it is by then", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const expected = await read();
		const newer = { ...withNotes("a"), details: LINES, level: LEVEL };
		await elsewhere(newer);
		const before = await cell();
		const result = await update({ notes: "mine" }, expected);
		expect(result).toEqual({ before, after: await cell(), conflicts: [] });
		expect((await cell()).entry).toEqual({ ...newer, notes: "mine" });
	});

	it("M-24: leaves a part that changed, names it, and still writes the others", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const expected = await read();
		await elsewhere(withNotes("theirs"));
		const result = await update({ notes: "mine", details: LINES }, expected);
		expect(result.conflicts).toEqual(["notes"]);
		expect(result.before.entry).toEqual(withNotes("theirs"));
		expect((await cell()).entry).toEqual({ ...withNotes("theirs"), details: LINES });

		const now = await everything();
		expect(await update({ notes: "mine" }, expected)).toMatchObject({ conflicts: ["notes"] });
		expect(await everything()).toEqual(now);
		// Over the version that was found
		expect(await update({ notes: "mine" }, await read())).toMatchObject({ conflicts: [] });
		expect((await cell()).entry?.notes).toBe("mine");
	});

	it("M-24: an edit isn't written into a cell whose entry was deleted meanwhile", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const expected = await read();
		await elsewhere(null);
		expect(await update({ notes: "mine" }, expected)).toMatchObject({ conflicts: ["notes"] });
		expect((await cell()).entry).toBeUndefined();
	});

	it("M-24: the level is written whatever it was", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const expected = await read();
		await elsewhere({ ...withNotes("a"), level: { ...LEVEL, done: false } });
		expect(await update({ level: LEVEL }, expected)).toMatchObject({ conflicts: [] });
		expect((await cell()).entry?.level).toEqual(LEVEL);
	});

	it("M-24: a part that already holds the edit is no conflict, and nothing is written", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const expected = await read();
		await elsewhere(withNotes("mine"));
		const now = await everything();
		const found = await cell();
		expect(await update({ notes: "mine" }, expected)).toEqual({
			before: found,
			after: found,
			conflicts: [],
		});
		expect(await everything()).toEqual(now);
	});

	it("M-22: an entry left empty is deleted, and an empty cell that stays empty isn't written", async () => {
		const before = await everything();
		expect((await update(EMPTY_PARTS, EMPTY_PARTS)).after).toEqual({ stamp: null });
		expect(await everything()).toEqual(before);

		await write(DAY, TARGET_X, withNotes("a"));
		const { after } = await update(EMPTY_PARTS, await read());
		expect(after).toEqual({ stamp: { ...(await opened()), deleted: true } });
		expect((await cell()).entry).toBeUndefined();
	});

	it("#222: writes nothing into other data than the edits were made on", async () => {
		const at = { date: DAY, targetId: TARGET_X };
		await expect(updateEntryParts(at, { notes: "a" }, EMPTY_PARTS, "other")).rejects.toThrow(
			"cleared in another tab"
		);
		expect((await cell()).entry).toBeUndefined();
	});
});

describe("Two tabs at once", () => {
	it("M-24: of two edits of one part, one is written and the other is told", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		// Open before the race: a tab opens at its first use, and would otherwise come too late to overlap
		const tab = openTab();
		const expected = partsOf((await readEntry(DAY, TARGET_X, tab)).entry);
		const at = { date: DAY, targetId: TARGET_X };
		const [here, there] = await Promise.all([
			updateEntryParts(at, { notes: "here" }, expected, undefined, db),
			updateEntryParts(at, { notes: "there" }, expected, undefined, tab),
		]);
		expect([here.conflicts.length, there.conflicts.length].sort()).toEqual([0, 1]);
		const winner = here.conflicts.length ? "there" : "here";
		expect((await cell()).entry).toEqual(withNotes(winner));
	});

	it("M-17, D-6: of two Undos over the same version, one writes and the other is told", async () => {
		await write(DAY, TARGET_X, withNotes("a"));
		const tab = openTab();
		const { stamp } = await readEntry(DAY, TARGET_X, tab);
		const results = await Promise.all([
			restoreEntry(DAY, TARGET_X, withNotes("here"), stamp, db),
			restoreEntry(DAY, TARGET_X, withNotes("there"), stamp, tab),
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
		const copy = await updateEntry(DAY, TARGET_X, () => withNotes("copy"));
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
			const moved = await updateEntry(OTHER, TARGET_X, () => ({ ...withNotes("a"), date: OTHER }));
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
		const copy = await updateEntry(OTHER, TARGET_X, () => ({ ...withNotes("a"), date: OTHER }));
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
