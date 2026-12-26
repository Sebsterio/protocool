// Edits of a saved protocol by id (#213, ADR 0034 section 2): each patches the record as it is inside its transaction,
// checks the rules against it there, and throws, writing nothing, when the protocol or the target is gone.
import { db } from "@/data/db.ts";
import {
	addTargetTo,
	addTargetsTo,
	deleteTargetFrom,
	duplicateTargetIn,
	hideTargetIn,
	moveTargetIn,
	showTargetIn,
	updateProtocol,
	updateTarget,
} from "@/data/protocol-edits.ts";
import { deleteProtocol, getProtocol } from "@/data/protocols.ts";
import { describe, expect, it } from "vitest";

import { ID_A, ID_B, TARGET_X, TARGET_Y, protocolData, target } from "../support/builders.ts";
import { freshDatabasePerTest, openTab } from "../support/fresh-db.ts";
import { saveProtocol } from "../support/save-protocol.ts";

freshDatabasePerTest();

const NEW = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const X = target(TARGET_X, "Arms", { description: "Curls" });
const Y = target(TARGET_Y, "Back");
const sources = [{ id: ID_B, name: "Origin", author: "Ann", allowRepublish: true }];

const seed = (targets = [X, Y]) =>
	saveProtocol(ID_A, { ...protocolData("Mine", targets), sources });
const saved = async () => (await getProtocol(ID_A))!;
const targets = async () => (await saved()).targets;
const thirty = () =>
	Array.from({ length: 30 }, (_, i) =>
		target(i ? crypto.randomUUID() : TARGET_X, `t${i}`, i % 2 ? { hidden: true } : {})
	);

describe("updateProtocol", () => {
	it("P-15: changes the given field only, and returns the protocol as saved, its name trimmed", async () => {
		await seed();
		const before = await saved();
		const result = await updateProtocol(ID_A, { name: "  Renamed " });
		expect(result).toEqual({ ...before, name: "Renamed" });
		expect(await saved()).toEqual(result);
	});

	it("P-15: without a change it writes nothing", async () => {
		await seed();
		const record = await db.protocols.get(ID_A);
		expect(await updateProtocol(ID_A, {})).toEqual(await saved());
		expect(await db.protocols.get(ID_A)).toEqual(record);
	});
});

describe("edits at the same time in two tabs", () => {
	it("#213: each keeps what the others changed", async () => {
		await seed();
		const tab = openTab();
		await Promise.all([
			updateProtocol(ID_A, { name: "Renamed" }),
			hideTargetIn(ID_A, TARGET_X, tab),
			updateTarget(ID_A, TARGET_X, { name: "Biceps" }),
			updateProtocol(ID_A, { description: "New text" }, tab),
			moveTargetIn(ID_A, TARGET_Y, "up"),
			addTargetTo(ID_A, target(NEW, "Legs"), tab),
		]);
		expect(await saved()).toMatchObject({ name: "Renamed", description: "New text", sources });
		expect((await targets()).find((t) => t.id === TARGET_X)).toEqual({
			...X,
			name: "Biceps",
			hidden: true,
		});
		expect((await targets()).map((t) => t.id).sort()).toEqual([TARGET_X, TARGET_Y, NEW].sort());
	});
});

describe("updateTarget", () => {
	it("P-22, P-30: changes the given fields only; the id, the place and the hidden flag stay", async () => {
		await seed([{ ...X, hidden: true }, Y]);
		await updateTarget(ID_A, TARGET_X, { icon: "legs" });
		expect(await targets()).toEqual([{ ...X, hidden: true, icon: "legs" }, Y]);
	});

	it("P-25: an empty description removes it", async () => {
		await seed();
		await updateTarget(ID_A, TARGET_X, { description: "" });
		expect((await targets())[0]).not.toHaveProperty("description");
	});

	it("P-25: a name another target has is refused; the target's own name isn't", async () => {
		await seed();
		await expect(updateTarget(ID_A, TARGET_X, { name: " Back " })).rejects.toThrow(
			"Another target in this protocol has that name."
		);
		expect(await targets()).toEqual([X, Y]);
		await updateTarget(ID_A, TARGET_X, { name: "Arms" });
	});

	it("P-29: removing the levels of a target that lost its metrics meanwhile is refused", async () => {
		await seed();
		await updateTarget(ID_A, TARGET_X, { metrics: [] });
		await expect(updateTarget(ID_A, TARGET_X, { levels: [] })).rejects.toThrow(
			"A target needs at least one level or one metric."
		);
		expect((await targets())[0]!.levels).toEqual(X.levels);
	});
});

describe("the list of targets", () => {
	it("P-17: a new target goes at the end, without an empty description", async () => {
		await seed();
		await addTargetTo(ID_A, target(NEW, "Legs", { description: "" }));
		expect(await targets()).toEqual([X, Y, target(NEW, "Legs")]);
	});

	it("P-17, P-25: a new target with another target's name is refused", async () => {
		await seed();
		await expect(addTargetTo(ID_A, target(NEW, "Back"))).rejects.toThrow("has that name");
		expect(await targets()).toHaveLength(2);
	});

	it("P-39: several new targets go to the end in their order; one that is refused adds none", async () => {
		await seed();
		const legs = target(NEW, "Legs");
		const neck = target(ID_B, "Neck");
		await expect(addTargetsTo(ID_A, [legs, target(ID_B, "Back")])).rejects.toThrow("has that name");
		expect(await targets()).toEqual([X, Y]);
		await addTargetsTo(ID_A, [legs, neck]);
		expect(await targets()).toEqual([X, Y, legs, neck]);
	});

	it("P-19: at 30 targets, hidden ones included, a new target and a copy are refused", async () => {
		await seed(thirty());
		const full = "A protocol holds at most 30 targets.";
		await expect(addTargetTo(ID_A, target(NEW, "Legs"))).rejects.toThrow(full);
		await expect(duplicateTargetIn(ID_A, TARGET_X)).rejects.toThrow(full);
		expect(await targets()).toHaveLength(30);
	});

	it("P-16, P-18, P-20, P-21: duplicates, moves, hides and shows a target by its id", async () => {
		await seed();
		const names = async () => (await targets()).map((t) => t.name);
		await duplicateTargetIn(ID_A, TARGET_Y);
		expect(await names()).toEqual(["Arms", "Back (copy)", "Back"]);
		await moveTargetIn(ID_A, TARGET_X, "down");
		expect(await names()).toEqual(["Back (copy)", "Arms", "Back"]);
		await hideTargetIn(ID_A, TARGET_X);
		expect((await targets())[1]).toEqual({ ...X, hidden: true });
		await showTargetIn(ID_A, TARGET_X);
		expect((await targets())[2]).toEqual(X);
	});

	it.each([
		["P-16: Up on the first target", () => moveTargetIn(ID_A, TARGET_X, "up")],
		["P-20: Show on a target that is already shown", () => showTargetIn(ID_A, TARGET_X)],
		["P-21: Hide on a target that is already hidden", () => hideTargetIn(ID_A, NEW)],
		["P-15: the saved name with spaces", () => updateProtocol(ID_A, { name: " Mine " })],
		["P-25: the saved name of a target", () => updateTarget(ID_A, TARGET_X, { name: "Arms " })],
		[
			"P-28: the saved levels, with spaces and their keys in another order",
			() =>
				updateTarget(ID_A, TARGET_X, {
					levels: X.levels.map(({ id, label, intensity, recovery }) => ({
						recovery,
						intensity,
						label: `${label} `,
						id,
					})),
				}),
		],
	])("%s writes nothing", async (_what, edit) => {
		await seed([X, Y, target(NEW, "Legs", { hidden: true })]);
		await db.outbox.clear(); // as after a sync
		const record = await db.protocols.get(ID_A);
		await edit();
		expect(await db.protocols.get(ID_A)).toEqual(record);
		expect(await db.outbox.count()).toBe(0);
	});
});

describe("a deleted protocol or target", () => {
	const onTarget: [string, () => Promise<unknown>][] = [
		["updateTarget", () => updateTarget(ID_A, TARGET_X, { name: "Biceps" })],
		["updateTarget without changes", () => updateTarget(ID_A, TARGET_X, {})],
		["duplicateTargetIn", () => duplicateTargetIn(ID_A, TARGET_X)],
		["moveTargetIn", () => moveTargetIn(ID_A, TARGET_X, "down")],
		["hideTargetIn", () => hideTargetIn(ID_A, TARGET_X)],
		["showTargetIn", () => showTargetIn(ID_A, TARGET_X)],
		["deleteTargetFrom", () => deleteTargetFrom(ID_A, TARGET_X, db, { deleteData: true })],
	];
	const onProtocol: [string, () => Promise<unknown>][] = [
		...onTarget,
		["updateProtocol", () => updateProtocol(ID_A, { name: "Renamed" })],
		["updateProtocol without changes", () => updateProtocol(ID_A, {})],
		["addTargetTo", () => addTargetTo(ID_A, target(NEW, "Legs"))],
	];
	const everything = async () => [await db.protocols.toArray(), await db.outbox.toArray()];

	it.each(onProtocol)(
		"#213: %s on a deleted protocol throws and writes nothing",
		async (_n, edit) => {
			await seed();
			await deleteProtocol(ID_A);
			const before = await everything();
			await expect(edit()).rejects.toThrow("This protocol was deleted");
			expect(await everything()).toEqual(before);
			expect(await db.protocols.get(ID_A)).toMatchObject({ deleted: true });
		}
	);

	it.each(onTarget)("#213: %s on a deleted target throws and writes nothing", async (_n, edit) => {
		await seed();
		await deleteTargetFrom(ID_A, TARGET_X);
		const before = await everything();
		await expect(edit()).rejects.toThrow("This target was removed");
		expect(await everything()).toEqual(before);
	});

	it("#213: a protocol this device never had is refused too", async () => {
		await expect(updateProtocol(ID_B, { name: "Renamed" })).rejects.toThrow("was deleted");
		expect(await db.protocols.count()).toBe(0);
	});
});
