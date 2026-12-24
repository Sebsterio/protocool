import type { CellRef } from "@/contexts/modal";
import type { SavedProtocol } from "@/data/protocols";

/** The tracker's rows: the protocol's targets in protocol order, except hidden ones (T-4, P-22). */
export const visibleTargets = (protocol: SavedProtocol | null | undefined) =>
	(protocol?.targets ?? []).filter((target) => !target.hidden);

/** How long the second press of a double press can take. What the first one moves waits, or ignores presses, until then. */
export const DOUBLE_PRESS_MS = 400;

export const isSameCell = (a: CellRef, b: CellRef) =>
	a.date === b.date && a.targetId === b.targetId;

/** Indexes of the first and the last column of a range. */
export interface ColumnRange {
	first: number;
	last: number;
}

/** The columns in full view; null if none is. `start` is how far the first column begins after the view's left edge. */
export const columnsInView = (
	start: number,
	viewWidth: number,
	cellWidth: number
): ColumnRange | null => {
	// A pixel of tolerance: browsers round the scroll position
	const first = Math.max(0, Math.ceil((-start - 1) / cellWidth));
	const last = Math.floor((viewWidth - start + 1) / cellWidth) - 1;
	return last < first ? null : { first, last };
};

interface TabStopOptions {
	/** The cell that had the focus last. */
	lastCell: CellRef | null;
	/** It still has the focus. */
	hasFocus: boolean;
	/** The days drawn, as local dates. */
	dates: string[];
	targetIds: string[];
	/** The columns in full view, or null while that isn't known. */
	inView: ColumnRange | null;
	today: string;
}

/**
 * The one cell that Tab reaches (T-12): the last focused one, or else one in today's column, or else one in the first
 * column in full view. A cell out of view is passed over, because focusing it would scroll the days.
 */
export const gridTabStop = ({
	lastCell,
	hasFocus,
	dates,
	targetIds,
	inView,
	today,
}: TabStopOptions): CellRef | null => {
	const [firstTarget] = targetIds;
	const [firstDate] = inView ? dates.slice(inView.first) : dates;
	if (firstTarget === undefined || firstDate === undefined) return null;

	const isInView = (date: string) => {
		const column = dates.indexOf(date);
		return column >= 0 && (!inView || (column >= inView.first && column <= inView.last));
	};
	const isRowShown = !!lastCell && targetIds.includes(lastCell.targetId);
	// The focused cell stays the stop while it is drawn: with another one, Tab could lead to that one and not out
	if (
		lastCell &&
		isRowShown &&
		(isInView(lastCell.date) || (hasFocus && dates.includes(lastCell.date)))
	)
		return lastCell;
	return {
		date: isInView(today) ? today : firstDate,
		targetId: isRowShown ? lastCell.targetId : firstTarget,
	};
};
