// The device settings (A-13, ADR 0036): theme and mode, as one JSON value in localStorage. Nothing else reads or writes it,
// except public/appearance.js, which does the same as readAppearance() and applyAppearance() before the first paint: the
// key, the allowed values and the defaults are repeated there.

const KEY = "appearance";
const THEMES = ["sky", "mint", "ember"] as const;
const COLOR_MODES = ["system", "light", "dark"] as const;

export interface Appearance {
	theme: (typeof THEMES)[number];
	colorMode: (typeof COLOR_MODES)[number];
}

// A-11's default is System. It is Light until the Settings page can change it (#85, slice 8)
const DEFAULTS: Appearance = { theme: "sky", colorMode: "light" };

function storedValue(): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
		return typeof value === "object" && value !== null ? { ...value } : {};
	} catch {
		return {}; // localStorage is blocked, or the value isn't JSON
	}
}

/** The saved appearance, with the default for whatever is missing or not allowed. */
export function readAppearance(): Appearance {
	const stored = storedValue();
	return {
		theme: THEMES.find((theme) => theme === stored.theme) ?? DEFAULTS.theme,
		colorMode: COLOR_MODES.find((mode) => mode === stored.colorMode) ?? DEFAULTS.colorMode,
	};
}

// The browser bar follows the theme's background
function updateThemeColor(): void {
	document
		.querySelector('meta[name="theme-color"]')
		?.setAttribute("content", getComputedStyle(document.documentElement).backgroundColor);
}

function applyAppearance({ theme, colorMode }: Appearance): void {
	const { dataset } = document.documentElement;
	dataset.theme = theme;
	dataset.mode = colorMode;
	updateThemeColor();
}

/** Applies the saved appearance, and follows changes made in another tab and the device's own mode. */
export function startAppearance(): void {
	applyAppearance(readAppearance());
	window.addEventListener("storage", ({ key }) => {
		// A null key: the whole storage was cleared
		if (key === KEY || key === null) applyAppearance(readAppearance());
	});
	window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", updateThemeColor);
}
