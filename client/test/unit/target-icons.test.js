// The target icon lookup (client/src/assets/icons/target-icons.ts): a stored icon key is a string the schema accepts
// (lowercase letters, digits and dashes), which a library protocol can set to anything of that form.
import { describe, expect, it } from "vitest";

import { DEFAULT_ICON_KEY, getTargetIcon, iconKeys } from "@/assets/icons/target-icons";

describe("getTargetIcon", () => {
	it("P-26: finds a known key, and falls back to the default for an unknown or missing one", () => {
		expect(getTargetIcon("arms", "male")).not.toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
		expect(getTargetIcon("no-such-icon", "male")).toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
		expect(getTargetIcon(undefined, "male")).toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
	});

	// "constructor" is the one inherited name the key pattern allows
	it("P-26: falls back for 'constructor', instead of returning the inherited function", () => {
		expect(getTargetIcon("constructor", "male")).toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
	});

	it("A-26: the female set has its own chest, core, back and glutes, and shares the other icons", () => {
		const differing = iconKeys.filter(
			(key) => getTargetIcon(key, "female").url !== getTargetIcon(key, "male").url
		);
		expect(differing.sort()).toEqual(["back", "chest", "core", "glutes"]);
		expect(getTargetIcon("no-such-icon", "female")).toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
		expect(getTargetIcon("constructor", "female")).toBe(getTargetIcon(DEFAULT_ICON_KEY, "male"));
	});
});
