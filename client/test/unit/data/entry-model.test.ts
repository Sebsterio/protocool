// M4a acceptance tests (#160) for the data layer's rules on the entry model (ADR 0032, docs/spec): empty entries
// (M-22), the level snapshot (M-21), the recovery tail's precedence (T-7, T-9) and the deletion of data (P-6, P-21;
// each protocol's targets are its own, ADR 0033).
// They were expected-fail (#160) until #161 landed the data layer's rules; now they pass and are ordinary tests.
//
// The data layer functions are called with the arguments ADR 0032 and the brief for #160 give them
// (`deleteProtocol(id, db, { deleteData })`, `deleteTargetFrom(protocolId, targetId, db, { deleteData })`). The test data is built
// here, with the ids of support/builders.ts.
import { db } from "@/data/db.ts";
import { deleteEntry, restoreEntries } from "@/data/entries.ts";
import { getRecoveryLevel } from "@/data/entry-utils.ts";
import { deleteTargetFrom, hideTargetIn } from "@/data/protocol-edits.ts";
import { deleteProtocol, getProtocol } from "@/data/protocols.ts";
import { putArchivedTarget, write } from "@/data/write.ts";
import type { EntryData, EntryLevel, ProtocolData } from "@app/shared";
import { describe, expect, it } from "vitest";

import { ID_A, ID_B, TARGET_X, TARGET_Y } from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

const TARGET_Z = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TARGET_W = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const DAY = "2026-12-05";
const NEXT_DAY = "2026-12-06";

// -- builders: the new shapes (ADR 0032) ---------------------------------------------------------------------------

type Target = ProtocolData["targets"][number];
type Level = Target["levels"][number];

const level = (overrides: Partial<Level> = {}): Level => ({
	id: "l-hard",
	label: "Hard",
	intensity: 3,
	recovery: 2,
	...overrides,
});
const metric = { id: "m-sets", label: "sets", type: "number", default: 3 } as const;
const targetOf = (id: string, overrides: Partial<Target> = {}): Target => ({
	id,
	name: "Arms",
	icon: "arms",
	levels: [level()],
	metrics: [metric],
	...overrides,
});
const protocolOf = (name: string, targets: Target[]): ProtocolData => ({
	name,
	description: "",
	targets,
	sources: [],
});

const snapshot = (overrides: Partial<EntryLevel> = {}): EntryLevel => ({
	levelId: "l-hard",
	intensity: 3,
	recovery: 2,
	done: true,
	...overrides,
});
const line = (values: Record<string, number | boolean> = { "m-sets": 3 }, done = true) => ({
	values,
	done,
});
const entryOf = (
	date: string,
	targetId: string,
	overrides: Partial<EntryData> = {}
): EntryData => ({ date, targetId, details: [line()], level: null, ...overrides });
const emptyEntry = (date: string, targetId: string, overrides: Partial<EntryData> = {}) =>
	entryOf(date, targetId, { details: [], level: null, ...overrides });

const rowOf = (date: string, targetId: string) => db.entries.get(`${date}:${targetId}`);
const isTombstone = async (date: string, targetId: string) =>
	(await rowOf(date, targetId))?.deleted === true;

// -- M-22: an empty entry is never stored --------------------------------------------------------------------------

describe("M-22: an empty entry is never stored", () => {
	it("M-22: saving an empty entry on an empty cell writes nothing", async () => {
		// A non-empty entry is stored (the control), an empty one on another empty cell leaves no trace
		await saveEntry(DAY, TARGET_Y, entryOf(DAY, TARGET_Y), db);
		expect(await rowOf(DAY, TARGET_Y)).toMatchObject({ deleted: false });
		const outboxBefore = await db.outbox.count();

		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X), db);

		expect(await rowOf(DAY, TARGET_X)).toBeUndefined();
		expect(await getEntry(DAY, TARGET_X, db)).toBeUndefined();
		expect(await db.outbox.count()).toBe(outboxBefore);
	});

	it("M-22: saving an entry that has become empty writes a tombstone", async () => {
		await saveEntry(DAY, TARGET_X, entryOf(DAY, TARGET_X), db);
		expect(await getEntry(DAY, TARGET_X, db)).toBeDefined();

		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X), db);

		expect(await getEntry(DAY, TARGET_X, db)).toBeUndefined();
		expect(await isTombstone(DAY, TARGET_X)).toBe(true);
		expect(await db.outbox.get(`entry:${DAY}:${TARGET_X}`)).toBeDefined();
	});

	it("M-22: notes of only whitespace count as no notes", async () => {
		const blank = " \n\t  ";
		// On an empty cell: nothing is written
		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X, { notes: blank }), db);
		expect(await rowOf(DAY, TARGET_X)).toBeUndefined();

		// On a live entry: it is deleted
		await saveEntry(DAY, TARGET_Y, entryOf(DAY, TARGET_Y, { details: [], notes: "felt good" }), db);
		expect(await getEntry(DAY, TARGET_Y, db)).toBeDefined();
		await saveEntry(DAY, TARGET_Y, emptyEntry(DAY, TARGET_Y, { notes: blank }), db);
		expect(await getEntry(DAY, TARGET_Y, db)).toBeUndefined();
		expect(await isTombstone(DAY, TARGET_Y)).toBe(true);
	});

	it("M-22: an entry with only a level, notes or lines is stored", async () => {
		const onlyLevel = emptyEntry(DAY, TARGET_X, { level: snapshot({ done: false }) });
		const onlyNotes = emptyEntry(DAY, TARGET_Y, { notes: "felt good" });
		const onlyLines = entryOf(DAY, TARGET_Z);
		await saveEntry(DAY, TARGET_X, onlyLevel, db);
		await saveEntry(DAY, TARGET_Y, onlyNotes, db);
		await saveEntry(DAY, TARGET_Z, onlyLines, db);
		expect(await getEntry(DAY, TARGET_X, db)).toEqual(onlyLevel);
		expect(await getEntry(DAY, TARGET_Y, db)).toEqual(onlyNotes);
		expect(await getEntry(DAY, TARGET_Z, db)).toEqual(onlyLines);
	});

	it("M-22: lines of removed metrics' values still count; entry stored", async () => {
		// The cell would show no text, but the entry exists: it reads "Edit entry" and can be deleted (M-1, M-17)
		const removedOnly = emptyEntry(DAY, TARGET_X, {
			details: [line({ "m-removed": 5 }, false), line({}, true)],
		});
		await saveEntry(DAY, TARGET_X, removedOnly, db);
		expect(await getEntry(DAY, TARGET_X, db)).toEqual(removedOnly);
		expect(await rowOf(DAY, TARGET_X)).toMatchObject({ deleted: false });
	});

	it("M-22: clearing the level of a level-only entry deletes the entry", async () => {
		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X, { level: snapshot() }), db);
		expect(await getEntry(DAY, TARGET_X, db)).toBeDefined();
		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X, { level: null }), db);
		expect(await getEntry(DAY, TARGET_X, db)).toBeUndefined();
		expect(await isTombstone(DAY, TARGET_X)).toBe(true);
	});
});

describe("M-22: what saveEntry stores", () => {
	it("M-22: whitespace-only notes are dropped from an entry that has lines", async () => {
		await saveEntry(DAY, TARGET_X, entryOf(DAY, TARGET_X, { notes: " \n\t " }), db);
		const stored = await getEntry(DAY, TARGET_X, db);
		expect(stored).toEqual(entryOf(DAY, TARGET_X));
		expect(stored).not.toHaveProperty("notes");
	});

	it("M-22: notes with text are stored as typed", async () => {
		await saveEntry(DAY, TARGET_X, entryOf(DAY, TARGET_X, { notes: "  felt good \n" }), db);
		expect((await getEntry(DAY, TARGET_X, db))?.notes).toBe("  felt good \n");
	});

	it("M-22: an empty entry on a deleted record writes nothing more", async () => {
		await saveEntry(DAY, TARGET_X, entryOf(DAY, TARGET_X), db);
		await saveEntry(DAY, TARGET_X, null, db);
		const before = await rowOf(DAY, TARGET_X);
		const outboxBefore = await db.outbox.get(`entry:${DAY}:${TARGET_X}`);
		const clockBefore = await db.meta.get("clock");

		await saveEntry(DAY, TARGET_X, emptyEntry(DAY, TARGET_X), db);

		expect(await rowOf(DAY, TARGET_X)).toEqual(before);
		expect(await db.outbox.get(`entry:${DAY}:${TARGET_X}`)).toEqual(outboxBefore);
		expect(await db.meta.get("clock")).toEqual(clockBefore);
	});

	it("M-17, M-22: null still deletes an entry, whatever it holds", async () => {
		await saveEntry(DAY, TARGET_X, entryOf(DAY, TARGET_X, { level: snapshot(), notes: "x" }), db);
		await saveEntry(DAY, TARGET_X, null, db);
		expect(await getEntry(DAY, TARGET_X, db)).toBeUndefined();
		expect(await isTombstone(DAY, TARGET_X)).toBe(true);
	});
});

// -- M-21: the level is a snapshot ---------------------------------------------------------------------------------

describe("M-21: the level snapshot survives a change of the level", () => {
	const SAVED = entryOf(DAY, TARGET_X, { level: snapshot() });

	async function saveWithSnapshot() {
		await saveProtocol(ID_A, protocolOf("Alpha", [targetOf(TARGET_X)]), db);
		await saveEntry(DAY, TARGET_X, SAVED, db);
		const stored = await rowOf(DAY, TARGET_X);
		expect(stored?.data).toEqual(SAVED);
		return stored;
	}

	it("M-21: editing a level's intensity and recovery changes no entry", async () => {
		const before = await saveWithSnapshot();

		await saveProtocol(
			ID_A,
			protocolOf("Alpha", [targetOf(TARGET_X, { levels: [level({ intensity: 9, recovery: 5 })] })]),
			db
		);

		expect(await rowOf(DAY, TARGET_X)).toEqual(before);
		const entry = await getEntry(DAY, TARGET_X, db);
		expect(entry?.level).toEqual(snapshot());
		if (!entry) throw new Error("no entry saved");
		expect(getRecoveryLevel(NEXT_DAY, [entry], 14)).toEqual({
			today: 2,
			initial: 2,
			done: true,
			afterLevel: true,
		});
	});

	it("M-21: deleting the level changes no entry and no tail", async () => {
		const before = await saveWithSnapshot();

		await saveProtocol(ID_A, protocolOf("Alpha", [targetOf(TARGET_X, { levels: [] })]), db);

		expect(await rowOf(DAY, TARGET_X)).toEqual(before);
		const entry = await getEntry(DAY, TARGET_X, db);
		expect(entry?.level).toEqual(snapshot());
		if (!entry) throw new Error("no entry saved");
		expect(getRecoveryLevel(NEXT_DAY, [entry], 14)).toEqual({
			today: 2,
			initial: 2,
			done: true,
			afterLevel: true,
		});
	});

	it("M-21: a custom level (no levelId) is stored as the two numbers", async () => {
		const custom = entryOf(DAY, TARGET_X, {
			details: [],
			level: { intensity: 7, recovery: 4, done: false },
		});
		await saveEntry(DAY, TARGET_X, custom, db);
		expect(await getEntry(DAY, TARGET_X, db)).toEqual(custom);
		expect(getRecoveryLevel(NEXT_DAY, [custom], 14)).toEqual({
			today: 4,
			initial: 4,
			done: false,
			afterLevel: true,
		});
	});

	it("M-21: a line keeps the values of a removed metric", async () => {
		await saveProtocol(ID_A, protocolOf("Alpha", [targetOf(TARGET_X)]), db);
		const withOld = entryOf(DAY, TARGET_X, { details: [line({ "m-sets": 3, "m-old": 8 })] });
		await saveEntry(DAY, TARGET_X, withOld, db);
		const before = await rowOf(DAY, TARGET_X);

		await saveProtocol(ID_A, protocolOf("Alpha", [targetOf(TARGET_X, { metrics: [] })]), db);

		expect(await rowOf(DAY, TARGET_X)).toEqual(before);
		expect(await getEntry(DAY, TARGET_X, db)).toEqual(withOld);
	});
});

// -- T-7, T-9: the tail's precedence ------------------------------------------------------------------------------

describe("T-7 and T-9: the recovery tail", () => {
	const TODAY = "2026-12-10";
	/** The date `n` days before TODAY. */
	const back = (n: number) => new Date(Date.UTC(2026, 11, 10 - n)).toISOString().slice(0, 10);
	/** An entry `n` days back with a level of `recovery` days, planned or done. */
	const cast = (
		n: number,
		recovery: number,
		done: boolean,
		overrides: Record<string, unknown> = {}
	) =>
		entryOf(back(n), TARGET_X, {
			details: [],
			level: { intensity: 5, recovery, done },
			...overrides,
		});
	const tail = (entries: EntryData[]) => getRecoveryLevel(TODAY, entries, 14);

	it("T-7: a level's recovery of N days leaves N - i + 1 days i back", () => {
		expect(tail([cast(1, 3, true)])).toMatchObject({ today: 3, initial: 3, done: true });
		expect(tail([cast(2, 3, false)])).toMatchObject({ today: 2, initial: 3, done: false });
		expect(tail([cast(3, 3, true)])).toMatchObject({ today: 1, initial: 3, done: true });
		expect(tail([cast(4, 3, true)])).toBeNull();
	});

	it("T-7: says whether the day before has a level, at whose pill the tail starts or goes on", () => {
		expect(tail([cast(1, 3, true)])?.afterLevel).toBe(true);
		expect(tail([cast(2, 3, true)])?.afterLevel).toBe(false);
		expect(tail([cast(2, 3, true), cast(1, 3, true, { level: null })])?.afterLevel).toBe(false);
		// The day before has no recovery itself: the older tail goes on after its pill
		expect(tail([cast(2, 3, true), cast(1, 0, true)])).toEqual({
			today: 2,
			initial: 3,
			done: true,
			afterLevel: true,
		});
	});

	it("T-9: a done tail beats a planned one, even with less recovery left", () => {
		const planned = cast(1, 10, false); // 10 days left, planned
		const done = cast(3, 4, true); // 2 days left, done
		expect(tail([planned, done])).toMatchObject({ today: 2, initial: 4, done: true });
		expect(tail([done, planned])).toMatchObject({ today: 2, initial: 4, done: true });
	});

	it("T-9: between tails in the same state, the most recovery left wins", () => {
		const near = cast(1, 3, true); // 3 days left
		const far = cast(2, 6, true); // 5 days left
		expect(tail([near, far])).toMatchObject({ today: 5, initial: 6, done: true });
		const nearPlanned = cast(1, 3, false);
		const farPlanned = cast(2, 6, false);
		expect(tail([nearPlanned, farPlanned])).toMatchObject({ today: 5, initial: 6, done: false });
	});

	it("T-9: a tail with no recovery left doesn't beat one that has some", () => {
		const spent = cast(3, 2, true); // 0 days left
		const planned = cast(1, 1, false); // 1 day left
		expect(tail([spent, planned])).toMatchObject({ today: 1, initial: 1, done: false });
	});

	it("T-9: a cell with its own level shows no tail", () => {
		const earlier = cast(2, 6, true); // would leave 5 days
		// The control: without an entry on the day, the earlier one casts its tail
		expect(tail([earlier])).toMatchObject({ today: 5, initial: 6, done: true });
		const own = entryOf(TODAY, TARGET_X, {
			details: [],
			level: { intensity: 1, recovery: 0, done: false },
		});
		expect(tail([earlier, own])).toBeNull();
		const ownDone = entryOf(TODAY, TARGET_X, {
			details: [],
			level: { intensity: 1, recovery: 0, done: true },
		});
		expect(tail([earlier, ownDone])).toBeNull();
	});

	it("T-9: an entry on the day without a level doesn't hide a tail", () => {
		const earlier = cast(2, 6, true);
		const noLevel = entryOf(TODAY, TARGET_X, { details: [line({}, false)], level: null });
		expect(tail([earlier, noLevel])).toMatchObject({ today: 5, initial: 6, done: true });
	});

	it("T-7: an entry with level null casts no tail", () => {
		const plain = (n: number) => entryOf(back(n), TARGET_X, { details: [line()], level: null });
		const casting = cast(3, 4, false); // 2 days left, planned
		expect(tail([casting])).toMatchObject({ today: 2, initial: 4, done: false });
		expect(tail([plain(1), plain(2)])).toBeNull();
		expect(tail([plain(1), casting, plain(2)])).toMatchObject({
			today: 2,
			initial: 4,
			done: false,
		});
	});
});

// -- ADR 0039: what is kept of a target that leaves its protocol ------------------------------------------------------

describe("ADR 0039: the record of an archived target", () => {
	const x = targetOf(TARGET_X);
	const y = targetOf(TARGET_Y, { name: "Legs", hidden: true });
	const seed = () => saveProtocol(ID_A, protocolOf("Alpha", [x, y]), db);
	const archived = async (id: string) => {
		const record = await db.archivedTargets.get(id);
		if (record) expect((await db.outbox.get(`archivedTarget:${id}`))?.hlc).toBe(record.hlc); // it syncs
		return record;
	};

	it("P-21: Archive stores the target as it was, with its protocol's id and name", async () => {
		await seed();
		await deleteTargetFrom(ID_A, TARGET_X, db);
		expect(await archived(TARGET_X)).toMatchObject({
			deleted: false,
			data: { target: x, protocolId: ID_A, protocolName: "Alpha" },
		});
		expect(await archived(TARGET_Y)).toBeUndefined();
	});

	it("P-6: Delete protocol, keep data stores every target, hidden ones included", async () => {
		await seed();
		await deleteProtocol(ID_A, db);
		expect((await archived(TARGET_X))?.data).toEqual({
			target: x,
			protocolId: ID_A,
			protocolName: "Alpha",
		});
		expect((await archived(TARGET_Y))?.data?.target).toEqual(y);
	});

	it("P-6, P-21: Delete writes a tombstone, also where no record is known", async () => {
		await seed();
		await deleteTargetFrom(ID_A, TARGET_X, db, { deleteData: true });
		expect(await archived(TARGET_X)).toMatchObject({ deleted: true });
		await deleteProtocol(ID_A, db, { deleteData: true });
		const record = await archived(TARGET_Y);
		expect(record).toMatchObject({ deleted: true });
		expect(record?.data).toBeUndefined();
	});

	it.each([
		[true, "changed"],
		[false, "written"],
	])(
		"M-33, P-6: after a protocol was deleted (its data too: %s), Undo of a cell gives %s",
		async (deleteData, status) => {
			await seed();
			const day = "2026-12-04";
			await saveEntry(day, TARGET_X, {
				date: day,
				targetId: TARGET_X,
				details: [],
				level: null,
				notes: "a",
			});
			const deletion = await deleteEntry(day, TARGET_X);
			await deleteProtocol(ID_A, db, { deleteData });
			const undo = { date: day, targetId: TARGET_X, ...deletion! };
			expect(await restoreEntries([undo])).toEqual({ status });
			expect((await getEntry(day, TARGET_X))?.notes).toBe(deleteData ? undefined : "a");
		}
	);

	it("S-8: deleting a protocol with its data leaves the targets archived from it earlier alone", async () => {
		await seed();
		await deleteTargetFrom(ID_A, TARGET_X, db);
		await deleteProtocol(ID_A, db, { deleteData: true });
		expect(await archived(TARGET_X)).toMatchObject({ deleted: false });
	});

	it("P-21: Hide stores nothing", async () => {
		await seed();
		await hideTargetIn(ID_A, TARGET_X, db);
		expect(await db.archivedTargets.count()).toBe(0);
	});

	it("P-21: an Archive whose record can't be written leaves the protocol as it was", async () => {
		await seed();
		const before = await db.protocols.get(ID_A);
		const fail = () => {
			throw new Error("boom");
		};
		db.archivedTargets.hook("creating", fail);
		try {
			await expect(deleteTargetFrom(ID_A, TARGET_X, db)).rejects.toThrow();
			await expect(deleteProtocol(ID_A, db)).rejects.toThrow();
		} finally {
			db.archivedTargets.hook("creating").unsubscribe(fail);
		}
		expect(await db.protocols.get(ID_A)).toEqual(before);
	});

	it("refuses a record under another target's id", async () => {
		const data = { target: x, protocolId: ID_A, protocolName: "Alpha" };
		await expect(write(db, () => putArchivedTarget(db, TARGET_Y, data))).rejects.toThrow(
			/archived as/
		);
	});
});

// -- P-6, P-21: deleting data deletes the entries of the protocol's own targets --------------------------------------

describe("P-6 and P-21: which entries data deletion removes", () => {
	/**
	 * Protocol A holds targets X and Y; protocol B holds W. Entries on two days for X, Y, W and Z (Z is in no
	 * protocol: its entries outlive its target). Each protocol's targets are its own (ADR 0033).
	 */
	async function seed() {
		await saveProtocol(
			ID_A,
			protocolOf("Alpha", [targetOf(TARGET_X), targetOf(TARGET_Y, { name: "Legs" })]),
			db
		);
		await saveProtocol(ID_B, protocolOf("Beta", [targetOf(TARGET_W)]), db);
		for (const targetId of [TARGET_X, TARGET_Y, TARGET_Z, TARGET_W]) {
			for (const date of [DAY, NEXT_DAY])
				await saveEntry(date, targetId, entryOf(date, targetId), db);
		}
		for (const targetId of [TARGET_X, TARGET_Y, TARGET_Z, TARGET_W]) {
			expect(await getEntry(DAY, targetId, db)).toBeDefined();
		}
	}
	const live = async (targetId: string) => [
		(await getEntry(DAY, targetId, db)) !== undefined,
		(await getEntry(NEXT_DAY, targetId, db)) !== undefined,
	];

	describe("P-6: Delete protocol", () => {
		it("P-6: Delete and data deletes every entry of the protocol's targets", async () => {
			await seed();
			await deleteProtocol(ID_A, db, { deleteData: true });

			expect(await getProtocol(ID_A, db)).toBeUndefined();
			expect(await live(TARGET_X)).toEqual([false, false]);
			expect(await live(TARGET_Y)).toEqual([false, false]);
			expect(await isTombstone(DAY, TARGET_Y)).toBe(true);
			expect(await isTombstone(NEXT_DAY, TARGET_Y)).toBe(true);
		});

		it("P-6: Delete and data leaves other protocols' entries and entries of no protocol alone", async () => {
			await seed();
			await deleteProtocol(ID_A, db, { deleteData: true });

			expect(await live(TARGET_W)).toEqual([true, true]);
			expect(await live(TARGET_Z)).toEqual([true, true]);
			// ...and the deletion did happen (the control)
			expect(await live(TARGET_Y)).toEqual([false, false]);
		});

		it("P-6: 'Delete protocol, keep data' keeps every entry", async () => {
			await seed();
			await deleteProtocol(ID_A, db);

			expect(await getProtocol(ID_A, db)).toBeUndefined();
			expect(await getProtocol(ID_B, db)).toBeDefined();
			for (const targetId of [TARGET_X, TARGET_Y, TARGET_Z, TARGET_W])
				expect(await live(targetId)).toEqual([true, true]);
			expect(await rowOf(DAY, TARGET_Y)).toMatchObject({ deleted: false });
		});

		it("P-6: deleteData: false behaves like keeping the data", async () => {
			await seed();
			await deleteProtocol(ID_A, db, { deleteData: false });

			expect(await getProtocol(ID_A, db)).toBeUndefined();
			for (const targetId of [TARGET_X, TARGET_Y, TARGET_Z, TARGET_W])
				expect(await live(targetId)).toEqual([true, true]);
		});

		it("P-6: Delete and data deletes the entries of the protocol's hidden targets too", async () => {
			await seed();
			await saveProtocol(
				ID_A,
				protocolOf("Alpha", [
					targetOf(TARGET_X),
					targetOf(TARGET_Y, { name: "Legs", hidden: true }),
				]),
				db
			);
			await deleteProtocol(ID_A, db, { deleteData: true });

			expect(await live(TARGET_Y)).toEqual([false, false]);
		});
	});

	describe("P-21: deleting a target", () => {
		it("P-21: Delete tombstones the target's entries and no others", async () => {
			await seed();
			await deleteTargetFrom(ID_A, TARGET_Y, db, { deleteData: true });

			expect((await getProtocol(ID_A, db))?.targets.map((t) => t.id)).toEqual([TARGET_X]);
			expect(await live(TARGET_Y)).toEqual([false, false]);
			expect(await isTombstone(DAY, TARGET_Y)).toBe(true);
			expect(await live(TARGET_X)).toEqual([true, true]);
			expect(await live(TARGET_W)).toEqual([true, true]);
			expect(await live(TARGET_Z)).toEqual([true, true]);
		});

		it("P-21: Archive removes the target and keeps its entries", async () => {
			await seed();
			await deleteTargetFrom(ID_A, TARGET_Y, db);

			expect((await getProtocol(ID_A, db))?.targets.map((t) => t.id)).toEqual([TARGET_X]);
			expect(await live(TARGET_Y)).toEqual([true, true]);
			expect(await rowOf(DAY, TARGET_Y)).toMatchObject({ deleted: false });
		});

		it("P-21: Hide keeps the target, hidden, and keeps its entries", async () => {
			await seed();
			await hideTargetIn(ID_A, TARGET_Y, db);

			const targets = (await getProtocol(ID_A, db))?.targets ?? [];
			expect(targets.map((t) => t.id)).toEqual([TARGET_X, TARGET_Y]);
			expect(targets[1]).toMatchObject({ id: TARGET_Y, hidden: true });
			expect(await live(TARGET_Y)).toEqual([true, true]);
		});

		it("P-21: a Delete whose entries can't be deleted leaves the protocol as it was, too", async () => {
			await seed();
			const before = await db.protocols.get(ID_A);
			const outboxBefore = await db.outbox.toArray();
			const fail = () => {
				throw new Error("boom");
			};
			db.entries.hook("updating", fail);
			try {
				await expect(deleteTargetFrom(ID_A, TARGET_Y, db, { deleteData: true })).rejects.toThrow();
			} finally {
				db.entries.hook("updating").unsubscribe(fail);
			}

			expect(await db.protocols.get(ID_A)).toEqual(before);
			expect(await live(TARGET_Y)).toEqual([true, true]);
			expect(await db.outbox.toArray()).toEqual(outboxBefore);
		});
	});
});
