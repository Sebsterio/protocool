// The Entry modal's draft without React (spec: tracker.md, M-21, M-24, M-28, M-30): what an edit changes, what a look at the
// database shows, and what Undo goes back to.
import type { EntryParts } from "@/data/entry-utils.ts";
import { describe, expect, it } from "vitest";

import {
	dropEdit,
	editPart,
	hasUnstored,
	openDraft,
	overwritePart,
	valuesOf,
	withFound,
	withWritten,
} from "@/containers/entry-modal/entry-draft.ts";

import { remoteStamp } from "./support/builders.ts";

const TARGET = {
	metrics: [
		{ id: "reps", label: "reps", type: "number" as const, default: 5 },
		{ id: "warm", label: "warm", type: "checkbox" as const, default: false },
	],
};
const line = (reps: number, extra = {}) => ({ values: { reps, ...extra }, done: true });
const level = (intensity: number) => ({ intensity, recovery: 1, done: true });
const PARTS: EntryParts = { details: [line(5)], level: level(2), notes: "a" };
const entry = (parts: Partial<EntryParts> = {}) => ({
	date: "2026-12-04",
	targetId: "t",
	...PARTS,
	...parts,
});
let reads = 0;
const read = (parts: Partial<EntryParts>) => ({
	entry: entry(parts),
	stamp: { hlc: remoteStamp(0, reads++), deleted: false },
});
const open = (parts?: Partial<EntryParts>) => openDraft(TARGET, entry(parts));

describe("valuesOf", () => {
	it("M-21: lines that show what is stored keep the values of removed metrics; edited ones drop them", () => {
		const old = line(5, { gone: 7 });
		const draft = open({ details: [old] });
		const [row] = draft.rows;
		if (!row) throw new Error("no row");
		const typed = (reps: number) =>
			editPart(draft, "details", { rows: [{ ...row, inputs: { ...row.inputs, reps } }] });
		expect(valuesOf(TARGET, typed(5)).details).toEqual([old]);
		expect(hasUnstored(TARGET, typed(5))).toBe(false);
		expect(valuesOf(TARGET, typed(6)).details).toEqual([line(6)]);
		expect(hasUnstored(TARGET, typed(6))).toBe(true);
	});

	it("M-22: notes of only whitespace are none", () => {
		expect(valuesOf(TARGET, editPart(open(), "notes", { notes: " \n" })).notes).toBe("");
	});
});

describe("withFound", () => {
	it("M-24, M-28: shows what changed in the parts that weren't edited, and Undo goes back to that", () => {
		const edited = editPart(open(), "notes", { notes: "mine" });
		const found = { details: [line(9)], level: level(3), notes: "theirs" };
		const draft = withFound(TARGET, edited, found);
		expect(valuesOf(TARGET, draft)).toEqual({ ...found, notes: "mine" });
		expect(draft.baseline).toEqual({ ...found, notes: "a" });
		expect(draft.expected).toEqual({ ...found, notes: "a" });
		expect(draft.edited).toEqual(new Set(["notes"]));
	});

	it("M-24: the same edit made elsewhere is agreed to", () => {
		const edited = editPart(open(), "notes", { notes: "mine" });
		const draft = withFound(TARGET, edited, { ...PARTS, notes: "mine" });
		expect(draft.expected.notes).toBe("mine");
		expect(draft.baseline.notes).toBe("mine");
		expect(hasUnstored(TARGET, draft)).toBe(false);
	});
});

describe("withWritten", () => {
	it("M-30: what was typed during the write still waits", () => {
		const sent = { notes: "ab" };
		const during = editPart(open(), "notes", { notes: "abc" });
		const result = { before: read({}), after: read(sent), conflicts: [] };
		const draft = withWritten(TARGET, during, sent, result);
		expect(draft.waiting).toEqual(new Set(["notes"]));
		expect(draft.expected.notes).toBe("ab");
		expect(draft.baseline.notes).toBe("a");
		expect(draft.hasStored).toBe(true);
	});

	it("M-28: Undo goes back to a level from elsewhere that this one replaced", () => {
		const edited = editPart(open(), "level", { level: level(9) });
		const sent = { level: level(9) };
		const draft = withWritten(TARGET, edited, sent, {
			before: read({ level: level(4) }),
			after: read(sent),
			conflicts: [],
		});
		expect(draft.baseline.level).toEqual(level(4));
	});

	it("M-24: a part with a conflict stays as the user has it, and still waits", () => {
		const edited = editPart(open(), "notes", { notes: "mine" });
		const found = read({ notes: "theirs" });
		const draft = withWritten(
			TARGET,
			edited,
			{ notes: "mine" },
			{ before: found, after: found, conflicts: ["notes"] }
		);
		expect(draft).toMatchObject({ notes: "mine", hasStored: false });
		expect(draft.waiting).toEqual(new Set(["notes"]));
		expect(draft.expected.notes).toBe("a");

		const theirs = { ...PARTS, notes: "theirs" };
		expect(overwritePart(draft, "notes", theirs)).toMatchObject({
			notes: "mine",
			expected: { notes: "theirs" },
			baseline: { notes: "theirs" },
		});
		const dropped = dropEdit(TARGET, draft, "notes");
		expect(dropped).toMatchObject({ notes: "theirs", baseline: { notes: "theirs" } });
		expect(dropped.edited.size + dropped.waiting.size).toBe(0);
	});
});

describe("openDraft", () => {
	it("D-1, M-28: after a pick, Undo keeps its version, except of a part that changed meanwhile", () => {
		const stored = { ...PARTS, notes: "ab", details: [line(6)] };
		const draft = openDraft(TARGET, entry({ ...stored, details: [line(7)] }), {
			stored,
			baseline: PARTS,
		});
		expect(draft.baseline).toEqual({ ...PARTS, details: [line(7)] });
		expect(draft.edited.size).toBe(0);
	});
});
