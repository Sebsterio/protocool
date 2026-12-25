import type { CellRef } from "@/contexts/modal";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

import { arrowStep } from "@/utils/arrow-keys";
import getDateInfo, { daysBetween, fromLocalDate } from "@/utils/date";
import { focusTrackerCell, revealTrackerCell, trackerCellId } from "@/utils/tracker-cell";

import type { ColumnRange } from "./tracker.utils";
import { gridTabStop } from "./tracker.utils";

interface GridFocusOptions {
	cellWidth: number;
	/** The days drawn, as local dates. */
	dates: string[];
	/** The rows' target ids. */
	targetIds: string[];
	inView: ColumnRange | null;
	/** Today's local date. */
	today: string;
	/** The arrow keys move the focus to this cell. */
	onMove: (cell: CellRef) => void;
}

/** The keyboard in the grid of cells (T-12): one Tab stop, and the arrow keys move between the cells. */
export const useGridFocus = ({
	cellWidth,
	dates,
	targetIds,
	inView,
	today,
	onMove,
}: GridFocusOptions) => {
	const [lastCell, setLastCell] = useState<CellRef | null>(null);
	const [hasFocus, setHasFocus] = useState(false);
	// A cell to focus as soon as it is drawn
	const pending = useRef<CellRef | null>(null);

	const tabStop = gridTabStop({
		lastCell,
		hasFocus,
		dates,
		targetIds,
		inView,
		today,
	});

	const focusCell = (cell: CellRef) => {
		const find = (date: string) => document.getElementById(trackerCellId(date, cell.targetId));
		const element = find(cell.date);
		pending.current = element ? null : cell;
		if (element) {
			focusTrackerCell(element);
			return;
		}
		// Scrolling to where the day will be draws it
		const [firstDate] = dates;
		const drawn = firstDate === undefined ? null : find(firstDate);
		if (firstDate !== undefined && drawn)
			revealTrackerCell(drawn, daysBetween(firstDate, cell.date) * cellWidth);
	};

	// After every render, because any can draw the cell
	useLayoutEffect(() => {
		if (pending.current) focusCell(pending.current);
	});

	// The same function each time, for the memoised cells
	const onCellFocus = useCallback((cell: CellRef) => {
		pending.current = null;
		setLastCell(cell);
		setHasFocus(true);
	}, []);

	const onFocus = (e: FocusEvent<HTMLElement>) => {
		// The table takes the focus when the cell that had it is no longer drawn
		if (e.target === e.currentTarget) setHasFocus(false);
	};

	const onBlur = (e: FocusEvent<HTMLElement>) => {
		const next = e.relatedTarget;
		if (next instanceof Element && next.closest("[role=gridcell]")) return;
		setHasFocus(false);
		// Also when the browser says nothing about where it goes: the cell can be gone, while the next one is on its way
		if (next && next !== e.currentTarget) pending.current = null;
	};

	const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
		const step = arrowStep(e);
		if (!step || !tabStop || !(e.target instanceof Element)) return;
		const isOnTable = e.target === e.currentTarget;
		if (!isOnTable && !e.target.closest("[role=gridcell]")) return;
		e.preventDefault(); // the browser would scroll

		// With the key held down, the next step can come before the last one's cell is drawn
		const from = pending.current ?? tabStop;
		if (isOnTable && !pending.current) {
			onMove(from);
			focusCell(from);
			return;
		}
		const targetId = targetIds[targetIds.indexOf(from.targetId) + step.y];
		if (targetId === undefined) return;
		const { date } = getDateInfo(fromLocalDate(from.date), step.x);
		onMove({ date, targetId });
		focusCell({ date, targetId });
	};

	return { tabStop, onCellFocus, tableHandlers: { onFocus, onBlur, onKeyDown } };
};
