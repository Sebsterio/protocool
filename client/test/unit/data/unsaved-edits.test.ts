// The Entry modal's edits that a page couldn't store before it went away (#437; spec: tracker.md, M-30, A-22). The modal's
// side is in test/component/entry-autosave.test.jsx, and a real reload in test/e2e/entries.spec.js.
import { db } from "@/data/db.ts";
import { readDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { partsOf } from "@/data/entry-utils.ts";
import type { EntryParts } from "@/data/entry-utils.ts";
import { getNode, setMeta } from "@/data/meta.ts";
import { recoverUnsaved } from "@/data/recover-edits.ts";
import { applyResponse } from "@/data/sync-store.ts";
import { keepUnsaved, newUnsavedKey, watchUnsaved } from "@/data/unsaved-edits.ts";
import { putArchivedTarget, write } from "@/data/write.ts";
import { formatHlc, parseHlc } from "@app/shared";
import type { EntryData } from "@app/shared";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { ID_A, REMOTE_NODE, TARGET_X, entryData, line, protocolData } from "../support/builders.ts";
import { getEntry, saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();
beforeEach(async () => {
	localStorage.clear();
	await saveProtocol(ID_A, protocolData());
});
afterEach(() => vi.useRealTimers());

const DAY = "2026-12-04";
const LEVEL = { intensity: 2, recovery: 1, done: true };
const BEFORE = entryData(DAY, TARGET_X, { notes: "before", level: LEVEL });
const kept = () => Object.keys(localStorage);
const cell = () => getEntry(DAY, TARGET_X);

/** What a modal over `BEFORE` leaves behind. */
async function leave(edits: Partial<EntryParts>, ...expected: EntryParts[]) {
	const { generation } = await readDevice();
	keepUnsaved(newUnsavedKey(), {
		date: DAY,
		targetId: TARGET_X,
		generation,
		at: Date.now(),
		edits,
		expected: expected.length ? expected : [partsOf(BEFORE)],
	});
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

	it("#437, M-26: counts as made when the page went away, not at the start that stores it", async () => {
		const closedAt = Date.now() + 1000; // later than the protocol's stamp
		vi.useFakeTimers({ toFake: ["Date"], now: closedAt });
		await leave({ notes: "typed" }, partsOf(undefined));
		vi.setSystemTime(closedAt + 3_600_000);
		await recoverUnsaved();
		const [entry] = await db.entries.toArray();
		expect(parseHlc(entry!.hlc).wall).toBe(closedAt);
	});

	describe("#437, M-26: when a sync has brought another device's version before the edits are stored", () => {
		const closedAt = Date.now();
		const bring = async (hlc: string, entry?: EntryData) => {
			const id = `${DAY}:${TARGET_X}`;
			const change = entry
				? { type: "entry" as const, id, hlc, deleted: false as const, data: entry, rev: 1 }
				: { type: "entry" as const, id, hlc, deleted: true as const, rev: 1 };
			const response = { accepted: [], ignored: [], changes: [change], cursor: 1, more: false };
			await applyResponse(await readDevice(), response, [], { cursor: 0, epoch: undefined });
		};
		const stampAt = (wall: number) => formatHlc({ wall, counter: 0, node: REMOTE_NODE });
		const WITHOUT_NOTES = entryData(DAY, TARGET_X, { level: LEVEL });

		it.each([
			["edit", WITHOUT_NOTES],
			["deletion", undefined],
		])("a later %s wins", async (_, theirs) => {
			await leave({ notes: "typed" }, partsOf(undefined));
			await bring(stampAt(closedAt + 60_000), theirs);
			await recoverUnsaved();
			expect(await cell()).toEqual(theirs);
			expect(kept()).toEqual([]);
		});

		it("this device's own later version is no other device's, and gets the typed part", async () => {
			vi.useFakeTimers({ toFake: ["Date"], now: closedAt });
			await leave({ notes: "typed" }, partsOf(undefined));
			vi.setSystemTime(closedAt + 60_000); // another tab
			await saveEntry(DAY, TARGET_X, WITHOUT_NOTES);
			await recoverUnsaved();
			expect(await cell()).toEqual({ ...WITHOUT_NOTES, notes: "typed" });
		});

		it("#438: nor is one from before its clock was set back, which gave it a new node id", async () => {
			vi.useFakeTimers({ toFake: ["Date"], now: closedAt });
			await leave({ notes: "typed" }, partsOf(undefined));
			vi.setSystemTime(closedAt + 60_000); // another tab
			await saveEntry(DAY, TARGET_X, WITHOUT_NOTES);
			await setMeta("generation", await getNode());
			await setMeta("node", "0123456789abcdef");
			await recoverUnsaved();
			expect(await cell()).toEqual({ ...WITHOUT_NOTES, notes: "typed" });
		});

		it("an earlier edit keeps its parts, and gets the typed one", async () => {
			await leave({ notes: "typed" }, partsOf(undefined));
			await bring(stampAt(closedAt - 60_000), WITHOUT_NOTES);
			await recoverUnsaved();
			expect(await cell()).toEqual({ ...WITHOUT_NOTES, notes: "typed" });
		});

		it("a version that the modal knew is no later edit, although that device's clock is fast", async () => {
			const seen = stampAt(closedAt + 60_000);
			await bring(seen, WITHOUT_NOTES);
			const { generation } = await readDevice();
			keepUnsaved(newUnsavedKey(), {
				date: DAY,
				targetId: TARGET_X,
				generation,
				at: closedAt,
				seen,
				edits: { notes: "typed" },
				expected: [partsOf(WITHOUT_NOTES)],
			});
			await recoverUnsaved();
			expect(await cell()).toMatchObject({ notes: "typed" });
		});
	});

	it("#437: replaces what the modal itself was writing as the page went away", async () => {
		await saveEntry(DAY, TARGET_X, { ...BEFORE, notes: "typ" });
		await leave({ notes: "typed" }, partsOf(BEFORE), partsOf({ ...BEFORE, notes: "typ" }));
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "typed" });
	});

	it("#437, A-22: of two tabs that edited the same part, the one that closed first keeps its edit", async () => {
		const start = Date.now();
		vi.useFakeTimers({ toFake: ["Date"], now: start });
		await saveEntry(DAY, TARGET_X, BEFORE);
		// The browser lists the items in no useful order
		for (const after of [3, 1, 5, 2, 4]) {
			vi.setSystemTime(start + after);
			await leave({ notes: `closed after ${after}` });
		}
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "closed after 1" });
		expect(kept()).toEqual([]);
	});

	it("#437, P-21: makes no entry for a target that is gone", async () => {
		await leave({ notes: "typed" }, partsOf(undefined));
		await saveProtocol(ID_A, protocolData("No targets", []));
		await recoverUnsaved();
		expect(await cell()).toBeUndefined();
		expect(kept()).toEqual([]);
	});

	it("#437, ADR 0039: stores edits of an archived target, but not of one deleted with its data", async () => {
		const [archived] = protocolData().targets;
		const archive = (data: Parameters<typeof putArchivedTarget>[2]) =>
			write(db, () => putArchivedTarget(db, TARGET_X, data));
		await saveProtocol(ID_A, protocolData("No targets", []));
		await archive({ target: archived!, protocolId: ID_A, protocolName: "Mine" });
		await leave({ notes: "typed" }, partsOf(undefined));
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "typed" });

		await archive(null);
		await saveEntry(DAY, TARGET_X, null);
		await leave({ notes: "typed" }, partsOf(undefined));
		await recoverUnsaved();
		expect(await cell()).toBeUndefined();
	});

	it("#437: drops what the schema refuses, and goes on", async () => {
		await leave({ notes: "x".repeat(2000) }, partsOf(undefined));
		await leave({ level: LEVEL }, partsOf(undefined));
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ level: LEVEL });
		expect(kept()).toEqual([]);
	});

	it("#437: a tab that is open stores what another one leaves behind", async () => {
		onTestFinished(watchUnsaved(() => void recoverUnsaved()));
		await leave({ notes: "typed" }, partsOf(undefined));
		const [key] = kept();
		// A browser tells the other tabs; jsdom has none
		window.dispatchEvent(new StorageEvent("storage", { key, newValue: "{}" }));
		await vi.waitFor(async () => expect(await cell()).toMatchObject({ notes: "typed" }));
	});

	it("#437: a browser that lets the site store nothing, or no more, changes nothing", async () => {
		const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		onTestFinished(() => full.mockRestore());
		await leave({ notes: "typed" });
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

	it.each([
		["Dexie's", new Dexie.QuotaExceededError()],
		["the browser's", new DOMException("The disk failed", "NotReadableError")],
	])(
		"#437: keeps them for the next start when the database fails with %s error",
		async (_, error) => {
			await leave({ notes: "typed" }, partsOf(undefined));
			const fail = vi.spyOn(db.outbox, "put").mockRejectedValue(error);
			await recoverUnsaved();
			fail.mockRestore();
			expect(kept()).toHaveLength(1);
			await recoverUnsaved();
			expect(await cell()).toMatchObject({ notes: "typed" });
		}
	);

	it.each([
		"{",
		"null",
		"[]",
		'{"date":"2026-12-04"}',
		// Another shape, as from another version of the app
		(item: object) => ({ ...item, edits: { details: [{}] } }),
		(item: object) => ({ ...item, expected: "none" }),
		(item: object) => ({ ...item, at: 1e18 }),
	])("#437: drops %s, and goes on with the next one", async (damage) => {
		await saveEntry(DAY, TARGET_X, entryData(DAY, TARGET_X, { ...BEFORE, details: [line()] }));
		await leave({ notes: "damaged" });
		const [key] = kept();
		localStorage.setItem(
			key!,
			typeof damage === "string"
				? damage
				: JSON.stringify(damage(JSON.parse(localStorage.getItem(key!)!)))
		);
		await leave({ level: { ...LEVEL, intensity: 3 } });
		await recoverUnsaved();
		expect(await cell()).toMatchObject({ notes: "before", level: { intensity: 3 } });
		expect(kept()).toEqual([]);
	});
});
