// The tracker's sizes (A-19, A-20), in px at a scale of 100%. Change one here and everything follows: the stylesheets get
// them as custom properties, which the table sets.
import { useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

/** A day's column (A-19). */
const CELL_WIDTH = 90;
/** One line of text in a pill (T-8). */
const LINE_HEIGHT = 18;
/** What a cell's height adds to its lines. */
const CELL_PADDING = 18;
/** The selected cell's pill, its row's header and its date grow by this (T-16, T-17). */
const SELECTED_GROWTH = 1.5;
/** The selected pill grows further for its lines, up to this part of the screen each way (T-16). */
const SELECTED_MAX_SCREEN = 0.25;

export interface TrackerSizes {
	/** 1 at 100%. */
	scale: number;
	cellWidth: number;
	cellHeight: number;
	lineHeight: number;
	/** How many lines a pill has room for (A-20). */
	lines: number;
}

/** The sizes at a tracker scale in percent and a cell height in lines. */
export const trackerSizes = (percent: number, lines: number): TrackerSizes => {
	const px = (size: number) => Math.round(size * percent) / 100;
	return {
		scale: percent / 100,
		cellWidth: px(CELL_WIDTH),
		cellHeight: px(lines * LINE_HEIGHT + CELL_PADDING),
		lineHeight: px(LINE_HEIGHT),
		lines,
	};
};

export const sizeStyles = (sizes: TrackerSizes): CSSProperties & Record<`--${string}`, string> => ({
	"--tracker-scale": String(sizes.scale),
	"--cell-width": `${sizes.cellWidth}px`,
	"--cell-height": `${sizes.cellHeight}px`,
	"--line-height": `${sizes.lineHeight}px`,
	"--selected-growth": String(SELECTED_GROWTH),
	"--selected-max-width": `max(${SELECTED_GROWTH * sizes.cellWidth}px, ${SELECTED_MAX_SCREEN * 100}vw)`,
	// The lines of a name in the wide sidebar (T-4): a row of one line's height has room for two
	"--name-lines": String(sizes.lines === 1 ? 2 : 3),
});

/** How many lines the selected pill has room for on a screen of this height (T-16). */
export const selectedLines = ({ scale, cellHeight, lineHeight }: TrackerSizes, height: number) =>
	Math.floor(
		(Math.max(SELECTED_GROWTH * cellHeight, SELECTED_MAX_SCREEN * height) - CELL_PADDING * scale) /
			lineHeight
	);

const onResize = (update: () => void) => {
	window.addEventListener("resize", update);
	return () => window.removeEventListener("resize", update);
};
export const useSelectedLines = (sizes: TrackerSizes) =>
	useSyncExternalStore(onResize, () => selectedLines(sizes, window.innerHeight));
