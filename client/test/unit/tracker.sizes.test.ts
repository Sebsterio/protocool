import { expect, it } from "vitest";

import { selectedLines, sizeStyles, trackerSizes } from "@/containers/tracker/tracker.sizes.ts";

it("A-19: 100% is a 90 px column, and every size follows the scale", () => {
	expect(trackerSizes(100, 1)).toMatchObject({ cellWidth: 90, cellHeight: 36, lineHeight: 18 });
	expect(trackerSizes(70, 1)).toMatchObject({ cellWidth: 63, cellHeight: 25.2, lineHeight: 12.6 });
	expect(trackerSizes(150, 1)).toMatchObject({ cellWidth: 135, cellHeight: 54, lineHeight: 27 });
});

it("A-20: a cell is one line's height taller for each line", () => {
	expect([1, 2, 3].map((lines) => trackerSizes(100, lines).cellHeight)).toEqual([36, 54, 72]);
	expect(trackerSizes(100, 2).lines).toBe(2);
});

it("T-16: the selected cell never shows fewer lines than the others, also on a low screen", () => {
	expect(selectedLines(trackerSizes(150, 3), 360)).toBe(3);
	expect(selectedLines(trackerSizes(100, 3), 0)).toBe(3);
});

it("T-16: the selected cell's lines are 22 px high for its larger text, and follow the scale", () => {
	expect(trackerSizes(100, 1).selectedLineHeight).toBe(22);
	expect(trackerSizes(150, 1).selectedLineHeight).toBe(33);
	expect(sizeStyles(trackerSizes(100, 1))).toMatchObject({
		"--selected-text": "1.3",
		"--selected-line-height": "22px",
	});
});

it("T-16: on a phone the selected cell can grow to 1.75 times its width", () => {
	expect(sizeStyles(trackerSizes(100, 1, "vivid"))).toMatchObject({
		"--selected-max-width": "max(1.75 * 102px, 25vw)",
	});
});

it("T-23: Vivid's columns are 102 px, and 146 px on a wide screen, and Classic's stay 90 px", () => {
	expect(trackerSizes(100, 1, "vivid")).toMatchObject({ cellWidth: 102, cellHeight: 54 });
	expect(trackerSizes(100, 1, "vivid", true)).toMatchObject({ cellWidth: 146, cellHeight: 60 });
	expect(trackerSizes(50, 1, "vivid", true).cellWidth).toBe(73);
	expect(trackerSizes(100, 1, "classic", true).cellWidth).toBe(90);
});

it("T-16: at height 1 the selected cell has room for two lines in Vivid and one in Classic, at any scale, and for more on a screen that lets it grow", () => {
	for (let percent = 70; percent <= 150; percent += 10) {
		expect(selectedLines(trackerSizes(percent, 1, "vivid"), 0)).toBe(2);
		expect(selectedLines(trackerSizes(percent, 1, "vivid"), 640)).toBeGreaterThanOrEqual(3);
		expect(selectedLines(trackerSizes(percent, 1), 0)).toBe(1);
	}
});
