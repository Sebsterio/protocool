import { describe, expect, it } from "vitest";

import { columnsInView } from "@/containers/tracker/tracker.utils";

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
