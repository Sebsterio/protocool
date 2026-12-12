// M4 step 10 (#96), moved to the entry model of ADR 0032 (#161): entries are records with the id
// <local date>:<targetId>, read by date range.
//
// Contract these tests fix:
//   @/data/entries.ts (saveEntry and getEntry through support/entries.ts, which leaves out the version that the app
//   compares; that comparison: entry-versions.test.ts)
//     saveEntry(date: "YYYY-MM-DD", targetId, data: EntryData | null, database = db): Promise<void>
//         id = `${date}:${targetId}`; the row also has `date` and `targetId` (indexes date, targetId, [targetId+date]);
//         null writes a tombstone (deleted: true, no data, date and targetId kept)
//     getEntry(date, targetId, database = db): Promise<EntryData | undefined>     undefined when missing or deleted
//     listEntries(fromDate, toDate, database = db): Promise<EntryData[]>        both dates inclusive, live entries
//         only, ordered by date and then targetId
//   Hook (a useLiveQuery wrapper): useEntries(fromDate, toDate). The recovery look-back is recoveryTailDays
//   (entry-utils.test.ts), computed per screen by the tracker's Day.
import { db } from "@/data/db.ts";
import { listEntries } from "@/data/entries.ts";
import { describe, expect, it } from "vitest";

import { TARGET_X, TARGET_Y, entryData, entryLevel, line } from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";

freshDatabasePerTest();

describe("an entry record", () => {
	it("has the id <local date>:<targetId> and keeps its date and targetId as fields", async () => {
		const data = entryData("2026-12-04", TARGET_X);
		await saveEntry("2026-12-04", TARGET_X, data);
		const rows = await db.entries.toArray();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: `2026-12-04:${TARGET_X}`,
			date: "2026-12-04",
			targetId: TARGET_X,
			deleted: false,
			data,
		});
	});

	it("ADR 0032: refuses data whose date or target isn't the one it's saved under, and stores nothing", async () => {
		await expect(
			saveEntry("2026-12-05", TARGET_X, entryData("2026-12-04", TARGET_X))
		).rejects.toThrow();
		await expect(
			saveEntry("2026-12-04", TARGET_Y, entryData("2026-12-04", TARGET_X))
		).rejects.toThrow();
		// An empty entry is a delete: a mismatch must not delete the entry it's saved under
		await saveEntry("2026-12-05", TARGET_X, entryData("2026-12-05", TARGET_X));
		const empty = entryData("2026-12-04", TARGET_X, { details: [], level: null });
		await expect(saveEntry("2026-12-05", TARGET_X, empty)).rejects.toThrow();
		expect(await getEntry("2026-12-05", TARGET_X)).toBeDefined();
		await db.entries.clear();
		await db.outbox.clear();
		expect(await db.entries.count()).toBe(0);
		expect(await db.outbox.count()).toBe(0);
	});

	it("is found through the date, targetId and [targetId+date] indexes", async () => {
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await saveEntry("2026-12-05", TARGET_Y, entryData("2026-12-05", TARGET_Y));
		expect(await db.entries.where("date").equals("2026-12-04").count()).toBe(1);
		expect(await db.entries.where("targetId").equals(TARGET_Y).count()).toBe(1);
		expect(await db.entries.where("[targetId+date]").equals([TARGET_X, "2026-12-04"]).count()).toBe(
			1
		);
	});

	it("saving the same day and target again replaces the entry", async () => {
		await saveEntry(
			"2026-12-04",
			TARGET_X,
			entryData("2026-12-04", TARGET_X, { level: entryLevel(1) })
		);
		await saveEntry(
			"2026-12-04",
			TARGET_X,
			entryData("2026-12-04", TARGET_X, { level: entryLevel(3) })
		);
		expect(await db.entries.count()).toBe(1);
		expect((await getEntry("2026-12-04", TARGET_X))?.level?.intensity).toBe(3);
	});

	it("the same day with another target is another entry", async () => {
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await saveEntry("2026-12-04", TARGET_Y, entryData("2026-12-04", TARGET_Y));
		expect(await db.entries.count()).toBe(2);
	});
});

describe("getEntry", () => {
	it("gives the entry's data: its lines, level snapshot and notes", async () => {
		const data = entryData("2026-12-04", TARGET_X, {
			details: [line(true, { "p-sets": 5, "p-warm": false }), line(false, { "p-sets": 6 })],
			level: entryLevel(3, 2, false, "l-hard"),
			notes: "felt good",
		});
		await saveEntry("2026-12-04", TARGET_X, data);
		expect(await getEntry("2026-12-04", TARGET_X)).toEqual(data);
	});

	it("is undefined for a missing entry and for a deleted one", async () => {
		expect(await getEntry("2026-12-04", TARGET_X)).toBeUndefined();
		await saveEntry("2026-12-04", TARGET_X, entryData("2026-12-04", TARGET_X));
		await saveEntry("2026-12-04", TARGET_X, null);
		expect(await getEntry("2026-12-04", TARGET_X)).toBeUndefined();
	});
});

describe("listEntries", () => {
	const seed = async () => {
		for (const [date, targetId] of [
			["2026-12-05", TARGET_X],
			["2026-12-03", TARGET_Y],
			["2026-12-04", TARGET_Y],
			["2026-12-04", TARGET_X],
			["2026-11-30", TARGET_X],
			["2026-12-07", TARGET_X],
		] as const) {
			await saveEntry(date, targetId, entryData(date, targetId));
		}
	};

	it("gives the entries from the first date to the last, both included, by date and then target", async () => {
		await seed();
		const list = await listEntries("2026-12-03", "2026-12-05");
		expect(list.map((e) => [e.date, e.targetId])).toEqual([
			["2026-12-03", TARGET_Y],
			["2026-12-04", TARGET_X],
			["2026-12-04", TARGET_Y],
			["2026-12-05", TARGET_X],
		]);
	});

	it("leaves out deleted entries", async () => {
		await seed();
		await saveEntry("2026-12-04", TARGET_X, null);
		expect((await listEntries("2026-12-04", "2026-12-04")).map((e) => e.targetId)).toEqual([
			TARGET_Y,
		]);
	});

	it("is empty for a range without entries", async () => {
		await seed();
		expect(await listEntries("2026-01-01", "2026-01-31")).toEqual([]);
	});

	it("works across a month and a year boundary", async () => {
		await saveEntry("2026-12-31", TARGET_X, entryData("2026-12-31", TARGET_X));
		await saveEntry("2027-01-01", TARGET_X, entryData("2027-01-01", TARGET_X));
		expect((await listEntries("2026-12-31", "2027-01-01")).map((e) => e.date)).toEqual([
			"2026-12-31",
			"2027-01-01",
		]);
	});
});
