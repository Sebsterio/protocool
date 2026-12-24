import { expect, it } from "vitest";

import { trackerSizes } from "@/containers/tracker/tracker.sizes.ts";

it("A-19: 100% is a 90 px column, and every size follows the scale", () => {
	expect(trackerSizes(100, 1)).toMatchObject({ cellWidth: 90, cellHeight: 36, lineHeight: 18 });
	expect(trackerSizes(70, 1)).toMatchObject({ cellWidth: 63, cellHeight: 25.2, lineHeight: 12.6 });
	expect(trackerSizes(150, 1)).toMatchObject({ cellWidth: 135, cellHeight: 54, lineHeight: 27 });
});

it("A-20: a cell is one line's height taller for each line", () => {
	expect([1, 2, 3].map((lines) => trackerSizes(100, lines).cellHeight)).toEqual([36, 54, 72]);
	expect(trackerSizes(100, 2).lines).toBe(2);
});
