// M4 step 10 (#96): edits of a protocol's target list, ported from getModifiedTargets (protocols.utils.js) to the record
// model. Targets are matched by id, not by object identity, and nothing is mutated (today's duplicate mutated its input).
//
// Contract these tests fix: @/data/protocol-targets.ts, all pure, all return a new array
//   addTarget(targets, target)                        the new target goes last (P-17); none past 30 (P-19)
//   hideTarget / showTarget(targets, targetId)        hide in place; show moves it to the end (P-20, P-22)
//   replaceTarget(targets, targetId, newTarget)        swaps the target with that id in place
//   deleteTarget(targets, targetId)
//   duplicateTarget(targets, targetId)                inserts a copy BEFORE the original: name + " (copy)", a new id from
//                                                  crypto.randomUUID(); levels and metrics are kept as they are
//   moveTarget(targets, targetId, "up" | "down")      swaps with the previous or next target; at either end, no change
//   An unknown id leaves the order unchanged (a copy of the list).
import {
	addTarget,
	deleteTarget,
	duplicateTarget,
	hideTarget,
	moveTarget,
	newTarget,
	replaceTarget,
	showTarget,
} from "@/data/protocol-targets.ts";
import { describe, expect, it } from "vitest";

import { target } from "../support/builders.ts";

const make = () => {
	const a = target("standard-a", "a");
	const b = target("standard-b", "b");
	const c = target("standard-c", "c");
	return { a, b, c, targets: [a, b, c] };
};
const ids = (targets: { id: string }[]) => targets.map((f) => f.id);

describe("addTarget", () => {
	it("P-17: puts the new target last without touching the input", () => {
		const { a, b, c, targets } = make();
		const added = target("standard-new", "new");
		expect(addTarget(targets, added)).toEqual([a, b, c, added]);
		expect(targets).toEqual([a, b, c]);
	});

	it("P-19: adds nothing at 30 targets, hidden ones included", () => {
		const thirty = Array.from({ length: 30 }, (_, i) => ({
			...target(`t-${i}`, `t${i}`),
			...(i % 2 ? { hidden: true as const } : {}),
		}));
		expect(addTarget(thirty, target("t-new", "new"))).toHaveLength(30);
	});
});

describe("hideTarget and showTarget", () => {
	it("P-21, P-22: Hide keeps the target in place, flagged hidden", () => {
		const { a, b, c, targets } = make();
		expect(hideTarget(targets, b.id)).toEqual([a, { ...b, hidden: true }, c]);
		expect(targets).toEqual([a, b, c]);
	});

	it("P-20: Show drops the flag and moves the target to the end", () => {
		const { a, b, c } = make();
		const shown = showTarget([a, { ...b, hidden: true }, c], b.id);
		expect(shown).toEqual([a, c, b]);
		expect(shown[2]).not.toHaveProperty("hidden");
	});
});

describe("newTarget", () => {
	it("P-17: is blank, with a new id and the given icon", () => {
		const blank = newTarget("cardio");
		expect(blank).toMatchObject({ name: "", icon: "cardio", levels: [], metrics: [] });
		expect(blank.id).not.toBe(newTarget("cardio").id);
	});
});

describe("deleteTarget", () => {
	it("P-21: removes the target with that id without touching the input", () => {
		const { a, c, targets } = make();
		expect(deleteTarget(targets, "standard-b")).toEqual([a, c]);
		expect(targets).toHaveLength(3);
	});

	it("matches by id: an equal copy of the target (another object) is found", () => {
		const { a, c, targets } = make();
		expect(deleteTarget(targets, { ...targets[1]! }.id)).toEqual([a, c]);
	});

	it("an unknown id leaves the targets as they are, as a new array", () => {
		const { targets } = make();
		const result = deleteTarget(targets, "standard-zzz");
		expect(result).toEqual(targets);
		expect(result).not.toBe(targets);
	});
});

describe("replaceTarget", () => {
	it("swaps the target with that id for the new one, in place", () => {
		const { a, b, c, targets } = make();
		const edited = { ...b, name: "B2" };
		expect(replaceTarget(targets, "standard-b", edited)).toEqual([a, edited, c]);
		expect(targets[1]).toBe(b);
	});

	it("an unknown id leaves the targets as they are", () => {
		const { targets } = make();
		expect(replaceTarget(targets, "standard-zzz", target("standard-new"))).toEqual(targets);
	});
});

describe("duplicateTarget", () => {
	it("P-18: inserts a copy before the original, named 'x (copy)', with a new id, and leaves the input alone", () => {
		const { a, b, c, targets } = make();
		const result = duplicateTarget(targets, "standard-b");
		expect(result).toHaveLength(4);
		expect(result[0]).toBe(a);
		expect(result[2]).toBe(b);
		expect(result[3]).toBe(c);
		const copy = result[1]!;
		expect(copy.name).toBe("b (copy)");
		expect(copy.id).not.toBe(b.id);
		expect(copy.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);
		expect({ ...copy, id: b.id, name: b.name }).toEqual(b); // levels, metrics, icon, description carried over
		expect(targets).toEqual([a, b, c]);
	});

	it("P-5: a long name is cut to fit, and never at the middle of an emoji", () => {
		const name = `${"a".repeat(42)}\u{1F600}${"b".repeat(6)}`; // 50 characters, the emoji across the cut at 43
		const result = duplicateTarget([target("standard-a", name)], "standard-a");
		expect(result[0]!.name).toBe(`${"a".repeat(42)} (copy)`);
	});

	it("#423, P-25: a copy whose name is taken gets a number, also when the name is cut", () => {
		let targets = [target("standard-a", "arms")];
		for (let i = 0; i < 3; i++) targets = duplicateTarget(targets, "standard-a");
		const names = targets.map((t) => t.name);
		expect(names).toEqual(["arms (copy)", "arms (copy 2)", "arms (copy 3)", "arms"]);

		const long = `${"a".repeat(43)} (copy)`; // 50 characters, and what the copy of it would be called
		const [copy] = duplicateTarget([target("standard-a", long)], "standard-a");
		expect(copy!.name).toBe(`${"a".repeat(41)} (copy 2)`);
	});

	it("two copies get different ids", () => {
		const { targets } = make();
		const once = duplicateTarget(targets, "standard-b");
		const twice = duplicateTarget(once, "standard-b");
		expect(new Set(ids(twice)).size).toBe(5);
	});

	it("an unknown id leaves the targets as they are", () => {
		const { targets } = make();
		expect(duplicateTarget(targets, "standard-zzz")).toEqual(targets);
	});
});

describe("moveTarget", () => {
	it("P-16: up swaps with the previous target (the input is untouched)", () => {
		const { a, b, c, targets } = make();
		expect(moveTarget(targets, "standard-b", "up")).toEqual([b, a, c]);
		expect(targets).toEqual([a, b, c]);
	});

	it("P-16: down swaps with the next target", () => {
		const { a, b, c, targets } = make();
		expect(moveTarget(targets, "standard-b", "down")).toEqual([a, c, b]);
	});

	it("P-16: moving the first target up, or the last one down, changes nothing (today's code wrapped around)", () => {
		const { targets } = make();
		expect(moveTarget(targets, "standard-a", "up")).toEqual(targets);
		expect(moveTarget(targets, "standard-c", "down")).toEqual(targets);
	});

	it("an unknown id leaves the order unchanged", () => {
		const { targets } = make();
		expect(moveTarget(targets, "standard-zzz", "up")).toEqual(targets);
	});

	it("P-22: a move in the visible list steps over hidden targets, which keep their places", () => {
		const { a, b, c } = make();
		const hiddenB = { ...b, hidden: true as const };
		expect(moveTarget([a, hiddenB, c], a.id, "down")).toEqual([c, hiddenB, a]);
		expect(moveTarget([a, hiddenB, c], c.id, "up")).toEqual([c, hiddenB, a]);
		expect(moveTarget([a, hiddenB, c], c.id, "down")).toEqual([a, hiddenB, c]);
	});
});
