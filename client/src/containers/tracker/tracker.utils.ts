import type { SavedProtocol } from "@/data/protocols";

/** The tracker's rows: the protocol's targets in protocol order, except hidden ones (T-4, P-22). */
export const visibleTargets = (protocol: SavedProtocol | null | undefined) =>
	(protocol?.targets ?? []).filter((target) => !target.hidden);

/** Indexes of the first and the last column of a range. */
export interface ColumnRange {
	first: number;
	last: number;
}

/** The columns in full view; null if none is. `start` is how far the first column begins after the view's left edge. */
export const columnsInView = (
	start: number,
	viewWidth: number,
	cellSize: number
): ColumnRange | null => {
	// A pixel of tolerance: browsers round the scroll position
	const first = Math.max(0, Math.ceil((-start - 1) / cellSize));
	const last = Math.floor((viewWidth - start + 1) / cellSize) - 1;
	return last < first ? null : { first, last };
};
