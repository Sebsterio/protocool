// The device settings (A-13, ADR 0036): theme, mode, cell size and the tracker's target column, as one JSON value in
// localStorage. Nothing else reads or writes it, except public/appearance.js, which does the same as readAppearance()
// and applyAppearance() before the first paint: the key, the allowed values and the defaults are repeated there. It
// leaves out the target column, which only the app draws.
import { useSyncExternalStore } from "react";

const KEY = "appearance";
export const THEMES = ["sky", "mint", "ember"] as const;
export const COLOR_MODES = ["system", "light", "dark"] as const;

export const CELL_SIZE_MIN = 60;
export const CELL_SIZE_MAX = 120;
export const CELL_SIZE_STEP = 10;

export interface Appearance {
	cellSize: number;
	theme: (typeof THEMES)[number];
	colorMode: (typeof COLOR_MODES)[number];
	/** The tracker's target column shows the names next to the icons (T-4). */
	targetsExpanded: boolean;
}

const DEFAULTS: Appearance = {
	theme: "sky",
	colorMode: "system",
	cellSize: 90,
	targetsExpanded: false,
};
const listeners = new Set<() => void>();
let current: Appearance | undefined;

function storedValue(): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
		return typeof value === "object" && value !== null ? { ...value } : {};
	} catch {
		return {}; // localStorage is blocked, or the value isn't JSON
	}
}

function loadAppearance(): Appearance {
	const stored = storedValue();
	const { cellSize } = stored;
	return {
		cellSize:
			typeof cellSize === "number" &&
			cellSize >= CELL_SIZE_MIN &&
			cellSize <= CELL_SIZE_MAX &&
			(cellSize - CELL_SIZE_MIN) % CELL_SIZE_STEP === 0
				? cellSize
				: DEFAULTS.cellSize,
		theme: THEMES.find((theme) => theme === stored.theme) ?? DEFAULTS.theme,
		colorMode: COLOR_MODES.find((mode) => mode === stored.colorMode) ?? DEFAULTS.colorMode,
		targetsExpanded: stored.targetsExpanded === true,
	};
}

export function readAppearance(): Appearance {
	return (current ??= loadAppearance());
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useAppearance(): Appearance {
	return useSyncExternalStore(subscribe, readAppearance);
}

// The browser bar follows the theme's background
function updateThemeColor(): void {
	document
		.querySelector('meta[name="theme-color"]')
		?.setAttribute("content", getComputedStyle(document.documentElement).backgroundColor);
}

function applyAppearance(appearance: Appearance): void {
	current = appearance;
	const { dataset, style } = document.documentElement;
	dataset.theme = appearance.theme;
	dataset.mode = appearance.colorMode;
	style.setProperty("--cell-size", appearance.cellSize + "px");
	updateThemeColor();
	for (const listener of listeners) listener();
}

export function saveAppearance(change: Partial<Appearance>): void {
	const next = { ...readAppearance(), ...change };
	try {
		localStorage.setItem(KEY, JSON.stringify(next));
	} catch {
		// Keep the choice in memory until reload even if storage is blocked.
	}
	applyAppearance(next);
}

function handleStorage({ key }: StorageEvent): void {
	// A null key means the whole storage was cleared.
	if (key === KEY || key === null) applyAppearance(loadAppearance());
}

/** Applies the saved appearance, and follows changes made in another tab and the device's own mode. */
export function startAppearance(): void {
	applyAppearance(loadAppearance());
	window.addEventListener("storage", handleStorage);
	window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", updateThemeColor);
}
