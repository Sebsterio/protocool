// The device settings (A-13, ADR 0036, ADR 0040): theme, mode, target icons and their style, and the tracker's skin, scale, cell height, presses, sidebar and "Saved" toast, as one JSON value
// in localStorage. Nothing else reads or writes it, except public/appearance.js, which sets the theme, the mode and
// the skin before the first paint as applyAppearance() does: the key, the allowed values and the defaults are repeated there. The rest
// only the app draws. The cell size that A-19 and A-20 replaced can still be stored; it is ignored.
import { useSyncExternalStore } from "react";

const KEY = "appearance";
export const THEMES = ["sky", "mint", "ember"] as const;
export const COLOR_MODES = ["system", "light", "dark"] as const;
/** The looks of the tracker's grid (A-24). */
export const TRACKER_SKINS = ["classic", "vivid"] as const;
/** How the target icons are drawn (A-32). */
export const ICON_STYLES = ["silhouette", "contour", "anatomic"] as const;
/** The body that the target icons show (A-26). */
export const TARGET_ICON_SETS = ["male", "female"] as const;

/** The tracker scale's range, in percent (A-19). */
export const TRACKER_SCALE_MIN = 70;
export const TRACKER_SCALE_MAX = 150;
export const TRACKER_SCALE_STEP = 10;
/** The cell heights: how many lines a cell has room for (A-20). */
export const CELL_HEIGHTS = [1, 2, 3] as const;

/** What a press on a tracker cell can do (T-20). */
export const PRESS_FUNCTIONS = [
	"cycleLevel",
	"doneAll",
	"doneNext",
	"duplicate",
	"move",
	"note",
	"edit",
	"nothing",
] as const;
/** Only the press on the selected cell can also deselect it (T-19). */
export const SECOND_PRESS_FUNCTIONS = ["deselect", ...PRESS_FUNCTIONS] as const;
export type PressFunction = (typeof PRESS_FUNCTIONS)[number];
export type SecondPressFunction = (typeof SECOND_PRESS_FUNCTIONS)[number];

export interface Appearance {
	/** In percent. */
	trackerScale: number;
	cellHeight: (typeof CELL_HEIGHTS)[number];
	theme: (typeof THEMES)[number];
	colorMode: (typeof COLOR_MODES)[number];
	trackerSkin: (typeof TRACKER_SKINS)[number];
	iconStyle: (typeof ICON_STYLES)[number];
	targetIcons: (typeof TARGET_ICON_SETS)[number];
	/** The tracker's target column shows the names next to the icons (T-4). */
	targetsExpanded: boolean;
	/** A toast with Undo says that the Entry modal saved something (M-28, A-36). */
	savedToast: boolean;
	/** The presses on a cell that can be set (T-19, A-21): on the selected one, */
	secondPress: SecondPressFunction;
	/** a long one on a cell that isn't selected, */
	longPress: PressFunction;
	/** and a long one on the selected cell. */
	longPressSelected: PressFunction;
}

const DEFAULTS: Appearance = {
	theme: "sky",
	colorMode: "system",
	trackerSkin: "vivid",
	iconStyle: "silhouette",
	targetIcons: "male",
	trackerScale: 100,
	cellHeight: 3, // For now: 1 again once the starter protocol fills a phone's screen (A-20, #391)
	targetsExpanded: false,
	savedToast: true,
	secondPress: "deselect",
	longPress: "edit",
	longPressSelected: "edit",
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
	const { trackerScale } = stored;
	return {
		trackerScale:
			typeof trackerScale === "number" &&
			trackerScale >= TRACKER_SCALE_MIN &&
			trackerScale <= TRACKER_SCALE_MAX &&
			(trackerScale - TRACKER_SCALE_MIN) % TRACKER_SCALE_STEP === 0
				? trackerScale
				: DEFAULTS.trackerScale,
		cellHeight: CELL_HEIGHTS.find((lines) => lines === stored.cellHeight) ?? DEFAULTS.cellHeight,
		theme: THEMES.find((theme) => theme === stored.theme) ?? DEFAULTS.theme,
		colorMode: COLOR_MODES.find((mode) => mode === stored.colorMode) ?? DEFAULTS.colorMode,
		trackerSkin: TRACKER_SKINS.find((skin) => skin === stored.trackerSkin) ?? DEFAULTS.trackerSkin,
		iconStyle: ICON_STYLES.find((style) => style === stored.iconStyle) ?? DEFAULTS.iconStyle,
		targetIcons: TARGET_ICON_SETS.find((set) => set === stored.targetIcons) ?? DEFAULTS.targetIcons,
		targetsExpanded: stored.targetsExpanded === true,
		savedToast: stored.savedToast !== false,
		secondPress:
			SECOND_PRESS_FUNCTIONS.find((name) => name === stored.secondPress) ?? DEFAULTS.secondPress,
		longPress: PRESS_FUNCTIONS.find((name) => name === stored.longPress) ?? DEFAULTS.longPress,
		longPressSelected:
			PRESS_FUNCTIONS.find((name) => name === stored.longPressSelected) ??
			DEFAULTS.longPressSelected,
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
	const { dataset } = document.documentElement;
	dataset.theme = appearance.theme;
	dataset.mode = appearance.colorMode;
	dataset.trackerSkin = appearance.trackerSkin;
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

/** Every setting back to its default (A-35). Nothing stays stored, so that a later change of a default applies here too. */
export function resetAppearance(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// As in saveAppearance
	}
	applyAppearance({ ...DEFAULTS });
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
