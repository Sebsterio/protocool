import { expect, it } from "vitest";

import { formatMonth } from "@/utils/date.ts";

it("T-23: a month has its year only when it isn't this year's", () => {
	expect(formatMonth("2026-12-01", "2026-12-24")).toBe("December");
	expect(formatMonth("2027-01-31", "2026-12-24")).toBe("January 2027");
});
