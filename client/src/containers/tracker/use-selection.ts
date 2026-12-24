import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { isSameCell } from "./tracker.utils";

/** A press on these doesn't end the selection (T-15). The table marks its cells as grid cells. */
const KEEPS_SELECTION = "[role=gridcell], .quick-bar, .sync-status, .toast, .alert, .modal";

/**
 * The one selected cell (T-14, T-15). It is the Tracker's own state, so leaving the Tracker ends it. In Duplicate's pick
 * mode nothing is selected: the press goes to `useDuplicate`.
 */
export function useSelection() {
	const { view, openCell, cancelOpening } = useModal();
	const [selected, setSelected] = useState<CellRef | null>(null);
	// The same state, already before it renders: the second press of a double click must open the cell
	const latest = useRef<CellRef | null>(null);
	const select = useCallback(
		(cell: CellRef | null) => {
			// The last press's cell may still be being read, and would open over the new selection
			cancelOpening();
			latest.current = cell;
			setSelected(cell);
		},
		[cancelOpening]
	);

	const pressCell = useCallback(
		(cell: CellRef) => {
			if (latest.current && isSameCell(latest.current, cell)) openCell(cell);
			else select(cell);
		},
		[openCell, select]
	);

	/** The focus has moved to a cell with the arrow keys. */
	const leaveCell = useCallback(
		(next: CellRef) => {
			if (latest.current && !isSameCell(latest.current, next)) select(null);
		},
		[select]
	);

	// A layout effect: the pill has its own size again before the dialog's place shows it
	const isModalOpen = view.mode !== "closed";
	const wasModalOpen = useRef(isModalOpen);
	useLayoutEffect(() => {
		if (wasModalOpen.current && !isModalOpen) select(null);
		wasModalOpen.current = isModalOpen;
	}, [isModalOpen, select]);

	const isActive = !!selected && !isModalOpen;
	useEffect(() => {
		if (!isActive) return;
		const onClick = (e: MouseEvent) => {
			// The path and not the target's ancestors: the press can have removed what it was on
			const isKept = e
				.composedPath()
				.some((node) => node instanceof Element && node.matches(KEEPS_SELECTION));
			if (!isKept) select(null);
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") select(null);
		};
		document.addEventListener("click", onClick);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("click", onClick);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [isActive, select]);

	return { selected, pressCell, leaveCell };
}
