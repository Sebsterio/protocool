// The device settings (A-10, A-11, A-13, A-19, A-20; ADR 0036). public/appearance.js repeats what data/appearance.ts does, because it
// runs before the app's own script: every case runs both and compares <html>.
// The other settings aren't on <html>: only the app draws what they change.
import {
	readAppearance,
	resetAppearance,
	saveAppearance,
	startAppearance,
} from "@/data/appearance.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const firstPaintScript = readFileSync(
	path.join(import.meta.dirname, "../../../public/appearance.js"),
	"utf8"
);

const root = document.documentElement;

// jsdom has no matchMedia
const media = new EventTarget();

beforeEach(() => {
	localStorage.clear();
	delete root.dataset.theme;
	delete root.dataset.mode;
	delete root.dataset.trackerSkin;
	document.head.innerHTML = '<meta name="theme-color" content="" />';
	vi.stubGlobal("matchMedia", () => media);
});

function applied(run: () => void) {
	delete root.dataset.theme;
	delete root.dataset.mode;
	delete root.dataset.trackerSkin;
	run();
	return {
		theme: root.dataset.theme,
		colorMode: root.dataset.mode,
		trackerSkin: root.dataset.trackerSkin,
	};
}

const DEFAULTS = { theme: "sky", colorMode: "system", trackerSkin: "vivid" };
const PRESS_DEFAULTS = {
	secondPress: "deselect",
	longPress: "edit",
	longPressSelected: "edit",
};
/** The settings that the first-paint script doesn't know. */
const APP_DEFAULTS = {
	iconStyle: "silhouette",
	targetIcons: "male",
	trackerScale: 100,
	cellHeight: 3,
	targetsExpanded: false,
	savedToast: true,
	...PRESS_DEFAULTS,
};
const themes = ["sky", "mint", "ember"];
const modes = ["system", "light", "dark"];

const CASES: [string, string | null, typeof DEFAULTS][] = [
	["nothing saved", null, DEFAULTS],
	...themes.flatMap((theme) =>
		modes.map((colorMode): [string, string, typeof DEFAULTS] => [
			`${theme}, ${colorMode}`,
			JSON.stringify({ theme, colorMode }),
			{ ...DEFAULTS, theme, colorMode },
		])
	),
	["only a theme", '{"theme":"mint"}', { ...DEFAULTS, theme: "mint" }],
	["only a mode", '{"colorMode":"dark"}', { ...DEFAULTS, colorMode: "dark" }],
	["an unknown theme", '{"theme":"neon","colorMode":"dark"}', { ...DEFAULTS, colorMode: "dark" }],
	["an unknown mode", '{"theme":"ember","colorMode":"dim"}', { ...DEFAULTS, theme: "ember" }],
	["a tracker skin", '{"trackerSkin":"classic"}', { ...DEFAULTS, trackerSkin: "classic" }],
	["an unknown tracker skin", '{"trackerSkin":"neon"}', DEFAULTS],
	["values of other types", '{"theme":["mint"],"colorMode":1,"trackerSkin":["classic"]}', DEFAULTS],
	["not JSON", "{theme", DEFAULTS],
	["null", "null", DEFAULTS],
	["a string", '"mint"', DEFAULTS],
	["a number", "7", DEFAULTS],
	["an array", '["mint"]', DEFAULTS],
];

describe("A-13: the saved appearance", () => {
	it.each(CASES)(
		"A-13: %s: the app and the first-paint script agree",
		(_name, stored, expected) => {
			if (stored !== null) localStorage.setItem("appearance", stored);
			expect(applied(startAppearance)).toEqual(expected);
			expect(readAppearance()).toEqual({ ...APP_DEFAULTS, ...expected });
			expect(applied(() => window.eval(firstPaintScript))).toEqual(expected);
		}
	);

	it.each([
		...[70, 80, 90, 100, 110, 120, 130, 140, 150].map((scale) => [scale, scale]),
		...[60, 95, 160, "90", null, 1e9].map((scale) => [scale, 100]),
	])("A-19: a saved tracker scale of %j loads as %j", (trackerScale, expected) => {
		localStorage.setItem("appearance", JSON.stringify({ theme: "mint", trackerScale }));
		startAppearance();
		expect(readAppearance()).toMatchObject({ theme: "mint", trackerScale: expected });
	});

	it.each([
		...[1, 2, 3].map((lines) => [lines, lines]),
		...[0, 4, 1.5, "2", null].map((lines) => [lines, 3]),
	])("A-20: a saved cell height of %j loads as %j", (cellHeight, expected) => {
		localStorage.setItem("appearance", JSON.stringify({ cellHeight }));
		startAppearance();
		expect(readAppearance().cellHeight).toBe(expected);
	});

	it.each([
		["male", "male"],
		["female", "female"],
		["other", "male"],
		[["female"], "male"],
	])("A-26: saved target icons of %j load as %j", (targetIcons, expected) => {
		localStorage.setItem("appearance", JSON.stringify({ targetIcons }));
		startAppearance();
		expect(readAppearance().targetIcons).toBe(expected);
	});

	it.each([
		["silhouette", "silhouette"],
		["contour", "contour"],
		["anatomic", "anatomic"],
		["minimal", "silhouette"],
		[undefined, "silhouette"],
	])("A-32: a saved icon style of %j loads as %j", (iconStyle, expected) => {
		localStorage.setItem("appearance", JSON.stringify({ theme: "mint", iconStyle }));
		startAppearance();
		expect(readAppearance()).toMatchObject({ theme: "mint", iconStyle: expected });
	});

	it("A-19: a cell size saved before the tracker scale is ignored, and goes with the next save", () => {
		localStorage.setItem("appearance", '{"theme":"mint","cellSize":120}');
		startAppearance();
		expect(readAppearance()).toEqual({ ...DEFAULTS, ...APP_DEFAULTS, theme: "mint" });
		saveAppearance({ cellHeight: 2 });
		expect(localStorage.getItem("appearance")).not.toContain("cellSize");
	});

	it("falls back to the defaults when localStorage is blocked", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		expect(applied(startAppearance)).toEqual(DEFAULTS);
		expect(applied(() => window.eval(firstPaintScript))).toEqual(DEFAULTS);
	});

	it("A-13: saves a change without replacing the other settings", () => {
		localStorage.setItem("appearance", '{"theme":"mint"}');
		startAppearance();
		saveAppearance({ colorMode: "dark" });
		expect(JSON.parse(localStorage.getItem("appearance") ?? "null")).toEqual({
			...DEFAULTS,
			theme: "mint",
			colorMode: "dark",
			...APP_DEFAULTS,
		});
		expect(root.dataset).toMatchObject({ theme: "mint", mode: "dark" });
	});

	it("A-19, A-20: saving the scale and the cell height preserves theme and mode", () => {
		localStorage.setItem("appearance", '{"theme":"mint","colorMode":"dark"}');
		startAppearance();
		saveAppearance({ trackerScale: 70, cellHeight: 2 });
		expect(JSON.parse(localStorage.getItem("appearance") ?? "null")).toEqual({
			...DEFAULTS,
			...APP_DEFAULTS,
			theme: "mint",
			colorMode: "dark",
			trackerScale: 70,
			cellHeight: 2,
		});
	});

	it.each([
		[true, true],
		[false, false],
		["true", false],
		[1, false],
	])("T-4, A-13: a saved target column state of %j loads as %j", (targetsExpanded, expected) => {
		localStorage.setItem("appearance", JSON.stringify({ theme: "mint", targetsExpanded }));
		startAppearance();
		expect(readAppearance()).toEqual({
			...DEFAULTS,
			...APP_DEFAULTS,
			theme: "mint",
			targetsExpanded: expected,
		});
	});

	it.each([
		[{ secondPress: "edit", longPress: "move", longPressSelected: "nothing" }, {}],
		[{ longPress: "deselect" }, { longPress: "edit" }], // only the press on the selected cell has it
		[{ secondPress: "fly", longPress: 1, longPressSelected: null }, PRESS_DEFAULTS],
	])("T-19, A-21: saved presses of %j load, or else the default", (saved, corrected) => {
		localStorage.setItem("appearance", JSON.stringify(saved));
		startAppearance();
		expect(readAppearance()).toEqual({ ...DEFAULTS, ...APP_DEFAULTS, ...saved, ...corrected });
	});

	it("A-13: keeps applying changes when storage refuses writes", () => {
		startAppearance();
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		saveAppearance({ theme: "ember" });
		expect(root.dataset.theme).toBe("ember");
		saveAppearance({ colorMode: "light" });
		expect(readAppearance()).toEqual({
			...DEFAULTS,
			theme: "ember",
			colorMode: "light",
			...APP_DEFAULTS,
		});
		expect(root.dataset).toMatchObject({ theme: "ember", mode: "light" });
	});

	it("A-36: only a stored false turns the Saved toast off", () => {
		for (const [saved, isOff] of [
			['{"savedToast":false}', true],
			['{"savedToast":0}', false],
			['{"theme":"mint"}', false],
		] as const) {
			localStorage.setItem("appearance", saved);
			startAppearance();
			expect(readAppearance().savedToast).toBe(!isOff);
		}
	});

	it("A-35: a reset brings back every default, the target column's included, also when storage is blocked", () => {
		const changed = { theme: "ember", trackerScale: 150, targetsExpanded: true } as const;
		startAppearance();
		saveAppearance(changed);
		resetAppearance();
		expect(readAppearance()).toEqual({ ...DEFAULTS, ...APP_DEFAULTS });
		expect(root.dataset.theme).toBe("sky");
		expect(localStorage.getItem("appearance")).toBeNull();

		saveAppearance(changed);
		vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		resetAppearance();
		expect(readAppearance()).toEqual({ ...DEFAULTS, ...APP_DEFAULTS });
	});

	it("A-13: follows a change made in another tab, and no other key", () => {
		startAppearance();
		localStorage.setItem("appearance", '{"theme":"ember","colorMode":"dark","cellHeight":2}');
		window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
		expect(root.dataset.theme).toBe("sky");
		expect(readAppearance().cellHeight).toBe(3);
		window.dispatchEvent(new StorageEvent("storage", { key: "appearance" }));
		expect(root.dataset).toMatchObject({ theme: "ember", mode: "dark" });
		expect(readAppearance().cellHeight).toBe(2);
	});
});
