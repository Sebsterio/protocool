// The device settings (A-10, A-11, A-13; ADR 0036). public/appearance.js repeats what data/appearance.ts does, because it
// runs before the app's own script: every case runs both and compares <html>.
import { readAppearance, saveAppearance, startAppearance } from "@/data/appearance.ts";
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
	document.head.innerHTML = '<meta name="theme-color" content="" />';
	vi.stubGlobal("matchMedia", () => media);
});

function applied(run: () => void) {
	delete root.dataset.theme;
	delete root.dataset.mode;
	run();
	return { theme: root.dataset.theme, colorMode: root.dataset.mode };
}

const DEFAULTS = { theme: "sky", colorMode: "system" };
const themes = ["sky", "mint", "ember"];
const modes = ["system", "light", "dark"];

const CASES: [string, string | null, typeof DEFAULTS][] = [
	["nothing saved", null, DEFAULTS],
	...themes.flatMap((theme) =>
		modes.map((colorMode): [string, string, typeof DEFAULTS] => [
			`${theme}, ${colorMode}`,
			JSON.stringify({ theme, colorMode }),
			{ theme, colorMode },
		])
	),
	["only a theme", '{"theme":"mint"}', { ...DEFAULTS, theme: "mint" }],
	["only a mode", '{"colorMode":"dark"}', { ...DEFAULTS, colorMode: "dark" }],
	["an unknown theme", '{"theme":"neon","colorMode":"dark"}', { theme: "sky", colorMode: "dark" }],
	["an unknown mode", '{"theme":"ember","colorMode":"dim"}', { ...DEFAULTS, theme: "ember" }],
	["values of other types", '{"theme":["mint"],"colorMode":1}', DEFAULTS],
	["not JSON", "{theme", DEFAULTS],
	["null", "null", DEFAULTS],
	["a string", '"mint"', DEFAULTS],
	["a number", "7", DEFAULTS],
	["an array", '["mint"]', DEFAULTS],
];

describe("A-13: the saved appearance", () => {
	it.each(CASES)("%s: the app and the first-paint script agree", (_name, stored, expected) => {
		if (stored !== null) localStorage.setItem("appearance", stored);
		expect(applied(startAppearance)).toEqual(expected);
		expect(readAppearance()).toEqual(expected);
		expect(applied(() => window.eval(firstPaintScript))).toEqual(expected);
	});

	it("falls back to the defaults when localStorage is blocked", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		expect(applied(startAppearance)).toEqual(DEFAULTS);
		expect(applied(() => window.eval(firstPaintScript))).toEqual(DEFAULTS);
	});

	it("A-13: saves a change without replacing the other setting", () => {
		localStorage.setItem("appearance", '{"theme":"mint"}');
		startAppearance();
		saveAppearance({ colorMode: "dark" });
		expect(JSON.parse(localStorage.getItem("appearance") ?? "null")).toEqual({
			theme: "mint",
			colorMode: "dark",
		});
		expect(root.dataset).toMatchObject({ theme: "mint", mode: "dark" });
	});

	it("A-13: keeps applying changes when storage refuses writes", () => {
		startAppearance();
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		saveAppearance({ theme: "ember" });
		expect(root.dataset.theme).toBe("ember");
		saveAppearance({ colorMode: "light" });
		expect(readAppearance()).toEqual({ theme: "ember", colorMode: "light" });
		expect(root.dataset).toMatchObject({ theme: "ember", mode: "light" });
	});

	it("follows a change made in another tab, and no other key", () => {
		startAppearance();
		localStorage.setItem("appearance", '{"theme":"ember","colorMode":"dark"}');
		window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
		expect(root.dataset.theme).toBe("sky");
		window.dispatchEvent(new StorageEvent("storage", { key: "appearance" }));
		expect(root.dataset).toMatchObject({ theme: "ember", mode: "dark" });
	});
});
