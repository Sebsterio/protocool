import { expect } from "@playwright/test";

/** How many columns a grid lays its content out in. */
export const expectColumns = (grid, count) =>
	expect
		.poll(() =>
			grid.evaluate((el) => globalThis.getComputedStyle(el).gridTemplateColumns.split(" ").length)
		)
		.toBe(count);
