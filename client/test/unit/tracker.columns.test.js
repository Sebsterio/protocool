import { describe, expect, it } from "vitest";

import { columnsInView, gridTabStop } from "@/containers/tracker/tracker.utils";
import { scrollDistance } from "@/utils/tracker-cell";

describe("columnsInView (T-10)", () => {
	it("leaves out the columns cut off at either edge", () => {
		// Columns start at -125, -35, 55, ... in a view of 400: the third ends at 145, the fifth at 325, the sixth at 415
		expect(columnsInView(-125, 400, 90)).toEqual({ first: 2, last: 4 });
	});

	it("takes a column that touches the edge, also when the scroll position is rounded", () => {
		expect(columnsInView(0, 180, 90)).toEqual({ first: 0, last: 1 });
		expect(columnsInView(-0.6, 179, 90)).toEqual({ first: 0, last: 1 });
	});

	it("is null when no column fits", () => {
		expect(columnsInView(-45, 90, 90)).toBeNull();
		expect(columnsInView(0, 0, 90)).toBeNull();
	});
});

describe("gridTabStop (T-12)", () => {
	const dates = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];
	const stop = (options) =>
		gridTabStop({
			lastCell: null,
			hasFocus: false,
			dates,
			targetIds: ["a", "b"],
			inView: { first: 1, last: 3 },
			today: "2026-12-10",
			...options,
		});

	it("T-12: starts on today, or on the first day in full view when today isn't", () => {
		expect(stop()).toEqual({ date: "2026-12-10", targetId: "a" });
		expect(stop({ today: "2026-12-08" })).toEqual({ date: "2026-12-09", targetId: "a" });
		expect(stop({ today: "2026-11-01" })).toEqual({ date: "2026-12-09", targetId: "a" });
	});

	it("T-12: returns to the last cell while its day is in full view, and otherwise keeps its row", () => {
		const inView = { date: "2026-12-11", targetId: "b" };
		expect(stop({ lastCell: inView })).toEqual(inView);
		const cutOff = { date: "2026-12-12", targetId: "b" };
		expect(stop({ lastCell: cutOff })).toEqual({ date: "2026-12-10", targetId: "b" });
	});

	it("T-12: a focused cell stays the stop while it is drawn", () => {
		const cutOff = { date: "2026-12-12", targetId: "b" };
		expect(stop({ lastCell: cutOff, hasFocus: true })).toEqual(cutOff);
		const gone = { date: "2026-12-20", targetId: "b" };
		expect(stop({ lastCell: gone, hasFocus: true })).toEqual({ date: "2026-12-10", targetId: "b" });
	});

	it("T-12: goes to the first row when the last cell's target is hidden, and nowhere without rows", () => {
		const lastCell = { date: "2026-12-11", targetId: "hidden" };
		expect(stop({ lastCell })).toEqual({ date: "2026-12-10", targetId: "a" });
		expect(stop({ targetIds: [] })).toBeNull();
	});
});

describe("scrollDistance (T-12)", () => {
	it("T-12: scrolls as far as needed and no further", () => {
		expect(scrollDistance(100, 190, 100, 400)).toBe(0);
		expect(scrollDistance(70, 160, 100, 400)).toBe(-30);
		expect(scrollDistance(350, 440, 100, 400)).toBe(40);
	});

	it("T-12: shows the start of a cell that is larger than the view", () => {
		expect(scrollDistance(150, 600, 100, 400)).toBe(50);
	});
});
