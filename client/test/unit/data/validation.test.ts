// M4 step 10 (#96), review fix: every write is checked against the shared schemas first (a record the server refuses
// can't sync), so a bad save fails in the UI; and the UI's own generated names and counts stay within the schemas.
//
// Contract these tests fix:
//   saveProtocol / saveEntry / setCurrentProtocol / saveLibraryProtocol reject (throw Error "That can't be saved: …")
//   when the data fails ProtocolData / EntryData / SettingsData, and write nothing (no record, no outbox entry).
//   duplicateProtocol cuts the base name so that name + " (copy)" is at most 100 characters.
//   duplicateTarget cuts the base name so that name + " (copy)" is at most 50, and adds nothing at 30 targets;
//   addTarget adds nothing at 30 targets (MAX_TARGETS).
import { db } from "@/data/db.ts";
import { MAX_TARGETS, addTarget, duplicateTarget } from "@/data/protocol-targets.ts";
import { duplicateProtocol } from "@/data/protocols.ts";
import { ProtocolData } from "@workout-optimizer/shared";
import { describe, expect, it } from "vitest";

import { ID_A, TARGET_X, entryData, line, protocolData, target } from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

describe("writes are validated", () => {
	it("P-15: a protocol with an empty name is refused and nothing is written", async () => {
		await expect(saveProtocol(ID_A, protocolData(""))).rejects.toThrow(/can't be saved/);
		expect(await db.protocols.count()).toBe(0);
		expect(await db.outbox.count()).toBe(0);
	});

	it("M-3: an entry with notes over 1000 characters is refused", async () => {
		const date = "2026-01-01";
		await expect(
			saveEntry(date, TARGET_X, entryData(date, TARGET_X, { notes: "x".repeat(1001) }))
		).rejects.toThrow(/can't be saved/);
		expect(await db.entries.count()).toBe(0);
		expect(await db.outbox.count()).toBe(0);
	});

	it("an entry with a non-finite value is refused", async () => {
		const date = "2026-01-01";
		await expect(
			saveEntry(
				date,
				TARGET_X,
				entryData(date, TARGET_X, { details: [line(true, { "p-sets": Infinity })] })
			)
		).rejects.toThrow(/can't be saved/);
		expect(await db.entries.count()).toBe(0);
	});

	it("valid data is stored as before", async () => {
		await saveProtocol(ID_A, protocolData("Alpha"));
		expect((await db.protocols.get(ID_A))?.data?.name).toBe("Alpha");
	});
});

describe("generated names and counts fit the schema", () => {
	it("P-5, P-15: duplicating a protocol with a 100-character name gives a name of at most 100", async () => {
		await saveProtocol(ID_A, protocolData("n".repeat(100)));
		const copyId = await duplicateProtocol(ID_A);
		const name = (await db.protocols.get(copyId))!.data!.name;
		expect(name.length).toBeLessThanOrEqual(100);
		expect(name.endsWith(" (copy)")).toBe(true);
	});

	it("P-18, P-25: duplicating a target with a 50-character name gives a name of at most 50", () => {
		const targets = [target(TARGET_X, "f".repeat(50))];
		const [copy] = duplicateTarget(targets, TARGET_X);
		expect(copy!.name.length).toBeLessThanOrEqual(50);
		expect(ProtocolData.safeParse(protocolData("P", [copy!])).success).toBe(true);
	});

	it("P-19: duplicating or adding at 30 targets changes nothing", () => {
		const targets = Array.from({ length: MAX_TARGETS }, (_, i) =>
			target(crypto.randomUUID(), `f${i}`)
		);
		expect(duplicateTarget(targets, targets[0]!.id)).toEqual(targets);
		expect(addTarget(targets, target(TARGET_X))).toEqual(targets);
		expect(addTarget(targets.slice(1), target(TARGET_X))).toHaveLength(MAX_TARGETS);
	});
});
