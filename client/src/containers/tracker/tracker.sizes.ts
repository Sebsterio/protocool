// The tracker's sizes (A-19, A-20), in px at a scale of 100%. Change one here and everything follows: the stylesheets get
// them as custom properties, which the table sets.
import type { Appearance } from "@/data/appearance";
import { useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

type Skin = Appearance["trackerSkin"];

/** A day's column: Classic's (A-19), and Vivid's, which is wider on a wide screen (T-23). */
const CELL_WIDTH = { classic: 90, vivid: 102, vividWide: 146 };
/** One line of text in a pill (T-8). */
const LINE_HEIGHT = 18;
/** The selected pill's text is this much larger (T-16), */
const SELECTED_TEXT = 1.3;
/** and its lines this high: at cell height 1 in Vivid, two of them fit in its SELECTED_HEIGHT. */
const SELECTED_LINE_HEIGHT = 22;
/** What a cell's height adds to its lines. Vivid's includes the space between the rows, as in vivid.scss. */
const CELL_PADDING = { classic: 18, vivid: 36, vividWide: 42 };
/** The space above and below a pill's lines. */
const PILL_PADDING = 18;
/** From this width on, a screen is wide; $screen-s in the stylesheets. */
const WIDE_SCREEN = 700;
/** The selected cell's pill and its date get this much wider (T-16, T-17), */
const SELECTED_WIDTH = 1.12;
/** and the pill up to this much, so that 99999·100·100 fits on a phone at the full text size (T-16). */
const SELECTED_MAX_WIDTH = 1.75;
/** The pill and its row's header get this much higher. */
const SELECTED_HEIGHT = 1.15;
/** A row of one line is so low that its header needs more, for the name and a larger icon (T-17). */
const SELECTED_LOW_HEADER_HEIGHT = 4 / 3;
/** A selected row header from this height on has room for a name of two lines under its icon (T-17). */
const TWO_LINE_NAME = 70;
/** The selected pill grows further for its lines, up to this part of the screen each way (T-16). */
const SELECTED_MAX_SCREEN = 0.25;

export interface TrackerSizes {
	/** 1 at 100%. */
	scale: number;
	cellWidth: number;
	cellHeight: number;
	lineHeight: number;
	selectedLineHeight: number;
	/** How many lines a pill has room for (A-20). */
	lines: number;
}

/** The sizes at a tracker scale in percent and a cell height in lines. */
export const trackerSizes = (
	percent: number,
	lines: number,
	skin: Skin = "classic",
	isWide = false
): TrackerSizes => {
	const look = skin === "vivid" && isWide ? "vividWide" : skin;
	const px = (size: number) => Math.round(size * percent) / 100;
	return {
		scale: percent / 100,
		cellWidth: px(CELL_WIDTH[look]),
		cellHeight: px(lines * LINE_HEIGHT + CELL_PADDING[look]),
		lineHeight: px(LINE_HEIGHT),
		selectedLineHeight: px(SELECTED_LINE_HEIGHT),
		lines,
	};
};

const selectedHeaderHeight = ({ lines }: TrackerSizes) =>
	lines === 1 ? SELECTED_LOW_HEADER_HEIGHT : SELECTED_HEIGHT;

export const sizeStyles = (sizes: TrackerSizes): CSSProperties & Record<`--${string}`, string> => ({
	"--tracker-scale": String(sizes.scale),
	"--cell-width": `${sizes.cellWidth}px`,
	"--cell-height": `${sizes.cellHeight}px`,
	"--line-height": `${sizes.lineHeight}px`,
	"--selected-text": String(SELECTED_TEXT),
	"--selected-line-height": `${sizes.selectedLineHeight}px`,
	"--selected-width": String(SELECTED_WIDTH),
	"--selected-height": String(SELECTED_HEIGHT),
	"--selected-header-height": String(selectedHeaderHeight(sizes)),
	"--selected-max-width": `max(${SELECTED_MAX_WIDTH} * ${sizes.cellWidth}px, ${SELECTED_MAX_SCREEN * 100}vw)`,
	// The lines of a name in the wide sidebar (T-4): a row of one line's height has room for two
	"--name-lines": String(sizes.lines === 1 ? 2 : 3),
	"--selected-name-lines": String(
		selectedHeaderHeight(sizes) * sizes.cellHeight < TWO_LINE_NAME * sizes.scale ? 1 : 2
	),
});

/** How many lines the selected pill has room for on a screen of this height, and never fewer than the others show (T-16). */
export const selectedLines = (
	{ scale, cellHeight, selectedLineHeight, lines }: TrackerSizes,
	height: number
) => {
	const room =
		Math.max(SELECTED_HEIGHT * cellHeight, SELECTED_MAX_SCREEN * height) - PILL_PADDING * scale;
	return Math.max(lines, Math.floor(room / selectedLineHeight + 0.01)); // the sizes are rounded
};

const onResize = (update: () => void) => {
	window.addEventListener("resize", update);
	return () => window.removeEventListener("resize", update);
};
export const useIsWide = () =>
	useSyncExternalStore(onResize, () => window.innerWidth >= WIDE_SCREEN);
export const useSelectedLines = (sizes: TrackerSizes) =>
	useSyncExternalStore(onResize, () => selectedLines(sizes, window.innerHeight));
