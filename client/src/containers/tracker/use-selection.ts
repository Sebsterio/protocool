import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { findTrackerCell } from "@/utils/tracker-cell";

import { isSameCell } from "./tracker.utils";

/** What the quick bar shows (Q-6, Q-8, Q-9, Q-13). `more` is a phone's second view of the actions. */
export type QuickView = "actions" | "more" | "level" | "input" | "note";

/** A press on these doesn't end the selection (T-15). The table marks its cells as grid cells. */
const KEEPS_SELECTION =
	"[role=gridcell], .quick-bar, .pick-banner, .sync-status, .toast, .alert, .modal";

/**
 * The one selected cell (T-14, T-15). It is the Tracker's own state, so leaving the Tracker ends it. In the pick mode
 * of Duplicate and Move nothing is selected: the press goes to `useTransfer`. While `isBusy`, the selection doesn't change.
 */
export function useSelection(isBusy: boolean) {
	const { view, cancelOpening } = useModal();
	const [selected, setSelected] = useState<CellRef | null>(null);
	const [quickView, setView] = useState<QuickView>("actions");
	// The same state, already before it renders: the second press of a double click must find the cell selected
	const latest = useRef<CellRef | null>(null);
	const latestView = useRef<QuickView>("actions");
	const setQuickView = useCallback((next: QuickView) => {
		latestView.current = next;
		setView(next);
	}, []);
	// A write or a toast's Undo can end after the user left the Tracker, and must not touch the next one
	const isGone = useRef(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
			latest.current = null;
		};
	}, []);

	const select = useCallback(
		(cell: CellRef | null) => {
			if (isGone.current) return;
			// The last press's cell may still be being read, and would open over the new selection
			cancelOpening();
			latest.current = cell;
			setSelected(cell);
			setQuickView("actions");
		},
		[cancelOpening, setQuickView]
	);

	/** Takes a press on a cell. False leaves it to the function of a press on the selected cell (T-19). */
	const pressCell = useCallback(
		(cell: CellRef) => {
			if (isBusy) return true;
			if (!latest.current || !isSameCell(latest.current, cell)) select(cell);
			// Back to the quick actions first, as with Escape
			else if (latestView.current !== "actions") setQuickView("actions");
			else return false;
			return true;
		},
		[isBusy, select, setQuickView]
	);

	const isSelected = useCallback(
		(cell: CellRef) => !!latest.current && isSameCell(latest.current, cell),
		[]
	);

	/** Selects the cell, if it isn't, and shows its note (Q-13). */
	const openNote = useCallback(
		(cell: CellRef) => {
			cancelOpening(); // an Edit that still reads the entry would open over the note
			if (!isSelected(cell)) select(cell);
			setQuickView("note");
		},
		[cancelOpening, isSelected, select, setQuickView]
	);

	/** The arrow keys move the focus to this cell, and the selection with it when there is one. */
	const moveSelection = useCallback(
		(next: CellRef) => {
			if (!isBusy && latest.current && !isSameCell(latest.current, next)) select(next);
		},
		[isBusy, select]
	);

	// A layout effect: the pill has its own size again before the dialog's place shows it
	const isModalOpen = view.mode !== "closed";
	const wasModalOpen = useRef(isModalOpen);
	useLayoutEffect(() => {
		if (wasModalOpen.current && !isModalOpen) select(null);
		wasModalOpen.current = isModalOpen;
	}, [isModalOpen, select]);

	const isBlocked = isModalOpen || isBusy;
	useEffect(() => {
		if (!selected || isBlocked) return;
		const onClick = (e: MouseEvent) => {
			// The path and not the target's ancestors: the press can have removed what it was on
			const isKept = e
				.composedPath()
				.some((node) => node instanceof Element && node.matches(KEEPS_SELECTION));
			if (!isKept) select(null);
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.isComposing) return;
			// A question over the bar takes its own (Q-13)
			if (e.composedPath().some((node) => node instanceof Element && node.matches(".modal")))
				return;
			// Back to the quick actions first (Q-10)
			if (quickView !== "actions") return setQuickView("actions");
			// The focus would be lost with the bar
			if (document.activeElement?.closest(".quick-bar")) {
				const cell = findTrackerCell(selected.date, selected.targetId);
				if (cell instanceof HTMLElement) cell.focus({ preventScroll: true });
			}
			select(null);
		};
		document.addEventListener("click", onClick);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("click", onClick);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [selected, isBlocked, quickView, select, setQuickView]);

	return {
		selected,
		isSelected,
		select,
		openNote,
		pressCell,
		moveSelection,
		quickView,
		setQuickView,
	};
}
