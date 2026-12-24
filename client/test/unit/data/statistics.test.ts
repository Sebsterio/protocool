// What the Statistics page reads: the current protocol, the archived targets and their entries (S-7 to S-9, ADR 0039).
import { db } from "@/data/db.ts";
import { deleteTargetFrom } from "@/data/protocol-edits.ts";
import { deleteProtocol, setCurrentProtocol } from "@/data/protocols.ts";
import { readStatistics } from "@/data/statistics.ts";
import { beforeEach, expect, it } from "vitest";

import {
	ID_A,
	ID_B,
	TARGET_X,
	TARGET_Y,
	entryData,
	protocolData,
	target,
} from "../support/builders.ts";
import { saveEntry } from "../support/entries.ts";
import { freshDatabasePerTest } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

const TARGET_Z = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

freshDatabasePerTest();
beforeEach(async () => {
	await saveProtocol(
		ID_A,
		protocolData("Mine", [target(TARGET_X, "Arms"), target(TARGET_Y, "Back", { hidden: true })])
	);
	await saveProtocol(ID_B, protocolData("Other", [target(TARGET_Z, "Abs")]));
	await setCurrentProtocol(ID_A);
	for (const [date, id] of [
		["2026-12-05", TARGET_X],
		["2026-12-04", TARGET_Y],
		["2026-12-06", TARGET_Z],
	] as const)
		await saveEntry(date, id, entryData(date, id));
});

const read = async () => {
	const { protocol, archived, entries } = await readStatistics();
	return {
		protocol: protocol?.name,
		archived: archived.map((a) => `${a.target.name} (${a.protocolName})`),
		dates: entries.map(({ date }) => date),
	};
};

it("S-7: gives the current protocol's entries by date, hidden targets included, and no other protocol's", async () => {
	expect(await read()).toEqual({
		protocol: "Mine",
		archived: [],
		dates: ["2026-12-04", "2026-12-05"],
	});
});

it("S-8, S-9: gives archived targets with their entries, by name, from any protocol", async () => {
	await deleteTargetFrom(ID_A, TARGET_X);
	await deleteProtocol(ID_B);
	expect(await read()).toEqual({
		protocol: "Mine",
		archived: ["Abs (Other)", "Arms (Mine)"],
		dates: ["2026-12-04", "2026-12-05", "2026-12-06"],
	});
});

it("S-9: leaves out an archived target without entries", async () => {
	await saveEntry("2026-12-05", TARGET_X, null);
	await deleteTargetFrom(ID_A, TARGET_X);
	expect((await read()).archived).toEqual([]);
});

it("S-8: leaves out data that was deleted with its target", async () => {
	await deleteTargetFrom(ID_A, TARGET_X, db, { deleteData: true });
	expect(await read()).toEqual({ protocol: "Mine", archived: [], dates: ["2026-12-04"] });
});

it("ADR 0039: a target that is back in a saved protocol isn't archived", async () => {
	await deleteTargetFrom(ID_A, TARGET_X);
	await saveProtocol(ID_B, protocolData("Other", [target(TARGET_X, "Arms")]));
	expect(await read()).toEqual({ protocol: "Mine", archived: [], dates: ["2026-12-04"] });
});

it("S-8: leaves out an entry whose target is in no protocol and has no record", async () => {
	await deleteTargetFrom(ID_A, TARGET_X);
	await db.archivedTargets.clear();
	expect((await read()).dates).toEqual(["2026-12-04"]);
});

it("S-8: without a saved protocol, the archived targets and their entries are still there", async () => {
	await deleteTargetFrom(ID_A, TARGET_X);
	await db.protocols.clear();
	const { protocol, archived, entries } = await readStatistics();
	expect(protocol).toBeNull();
	expect(archived.map((a) => a.target.id)).toEqual([TARGET_X]);
	expect(entries.map(({ date }) => date)).toEqual(["2026-12-05"]);
});
