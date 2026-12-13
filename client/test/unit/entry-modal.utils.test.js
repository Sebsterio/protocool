// The Entry modal's pure rules (#162): the notes' text (M-3, with ADR 0032's string rule) and what Save writes from a
// line's inputs (M-21).
import { isCleanString } from "@workout-optimizer/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	MAX_NOTES,
	cleanNotes,
	dayOf,
	lineOf,
	newRow,
	rowOf,
} from "@/containers/entry-modal/entry-modal.utils";

describe("cleanNotes", () => {
	it("M-3: keeps several lines and tabs", () => {
		expect(cleanNotes("first\n\tsecond")).toBe("first\n\tsecond");
	});

	it("M-3: drops pasted control characters other than line feed and tab, so the notes pass the string rule", () => {
		const pasted = "a\u0000b\u0007c\u001bd\u000be\u000cf";
		expect(cleanNotes(pasted)).toBe("abcdef");
		expect(isCleanString(cleanNotes(pasted), { multiline: true })).toBe(true);
	});

	it("M-3: turns a CRLF or a lone CR into a line feed", () => {
		expect(cleanNotes("one\r\ntwo\rthree")).toBe("one\ntwo\nthree");
	});

	it("M-3: drops lone surrogates and keeps whole emoji", () => {
		expect(cleanNotes("a\ud83db\udca9c 💪")).toBe("abc 💪");
	});

	it("M-3: cuts the notes at 1000 characters without splitting an emoji", () => {
		expect(cleanNotes("x".repeat(1005))).toHaveLength(MAX_NOTES);
		const cut = cleanNotes("x".repeat(999) + "💪");
		expect(cut).toBe("x".repeat(999));
		expect(isCleanString(cut, { multiline: true })).toBe(true);
	});
});

describe("lineOf", () => {
	const target = {
		metrics: [
			{ id: "m-sets", label: "sets", type: "number", default: 3 },
			{ id: "m-warm", label: "warm", type: "checkbox", default: false },
		],
	};
	const edit = (row, inputs) => ({ ...row, inputs: { ...row.inputs, ...inputs } });

	it("M-21: an unchanged line keeps its current metrics' values and drops a removed metric's", () => {
		const row = rowOf(target, { values: { "m-sets": 4, "m-gone": 9 }, done: false });
		expect(lineOf(target, row)).toEqual({ values: { "m-sets": 4 }, done: false });
	});

	it("M-21: a changed input is stored; one changed back is not", () => {
		const row = rowOf(target, { values: { "m-sets": 4 }, done: true });
		expect(lineOf(target, edit(row, { "m-warm": true })).values).toEqual({
			"m-sets": 4,
			"m-warm": true,
		});
		expect(lineOf(target, edit(row, { "m-warm": false })).values).toEqual({ "m-sets": 4 });
	});

	it("M-4: an emptied number box stores no value", () => {
		const row = rowOf(target, { values: { "m-sets": 4 }, done: true });
		expect(lineOf(target, edit(row, { "m-sets": undefined })).values).toEqual({});
	});

	it("M-21: a value whose type isn't its metric's is neither shown nor kept", () => {
		const row = rowOf(target, { values: { "m-sets": true, "m-warm": 2 }, done: true });
		expect(row.opening).toEqual({ "m-sets": undefined, "m-warm": false });
		expect(lineOf(target, row).values).toEqual({});
	});

	it("M-6: a new line holds the metrics' defaults", () => {
		expect(lineOf(target, newRow(target, false))).toEqual({
			values: { "m-sets": 3, "m-warm": false },
			done: false,
		});
	});
});

describe("dayOf", () => {
	afterEach(() => vi.useRealTimers());

	it("#214: M-12: is the date's place against the device's local date now, also across a year", () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
		expect(["2026-12-30", "2026-12-31", "2027-01-01"].map(dayOf)).toEqual([
			"past",
			"today",
			"future",
		]);
		vi.setSystemTime(new Date(2027, 0, 1, 0, 0));
		expect(dayOf("2026-12-31")).toBe("past");
	});
});
