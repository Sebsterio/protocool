import { useModal } from "@/contexts/modal";
import type { CellRef, OpenedCell, SourceCell } from "@/contexts/modal";
import type { CellUndo } from "@/data/entries";
import { copyEntry } from "@/data/entry-utils";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { isSameCell } from "./tracker.utils";

interface Copying {
	/** What is copied: the entry as it was when Duplicate was pressed (D-5). */
	source: SourceCell;
	/** The source's cell as its modal returns with it (D-1): the source, or what an Undo has put back there since. */
	origin: OpenedCell;
}
/** The user picks a destination (D-1). */
interface Picking extends Copying {
	mode: "picking";
}
/** The picked destination already holds an entry, until the user confirms (D-3). */
interface Confirming extends Copying {
	mode: "confirming";
	destination: OpenedCell;
}
type Pick = Picking | Confirming;

/**
 * The pick after the toast's Undo wrote a cell that it holds. The user did that here, so it is no change from elsewhere,
 * which M-24 would warn about. A destination that is empty now needs no question, and the user picks again.
 */
function afterUndo(pick: Pick, { entry: restored, stamp, ...cell }: CellUndo): Pick {
	const entry = restored ?? undefined;
	const origin = isSameCell(pick.origin, cell) ? { ...pick.origin, entry, stamp } : pick.origin;
	const { source } = pick;
	if (pick.mode === "picking") return { mode: "picking", source, origin };
	if (!isSameCell(pick.destination, cell)) return { ...pick, origin };
	return entry
		? { ...pick, origin, destination: { ...pick.destination, entry, stamp } }
		: { mode: "picking", source, origin };
}

/**
 * Duplicate's pick mode and its confirmation (D-1 to D-3). They are the Tracker's own state, so leaving the Tracker
 * ends them, and the source's modal doesn't return. `pressCell` takes a press on a cell outside the pick mode.
 */
export function useDuplicate(pressCell: (cell: CellRef) => void) {
	const { openCell, openEntry, setStartPicking, undone } = useModal();
	const [pick, setPick] = useState<Pick | null>(null);
	// The same state, already before it renders: a click or a read's result in between must not act on the old one
	const latest = useRef<Pick | null>(null);
	const moveTo = useCallback((next: Pick | null) => {
		latest.current = next;
		setPick(next);
	}, []);

	// The Entry modal starts the pick mode through this. A layout effect, so that it ends as the Tracker leaves
	useLayoutEffect(() => {
		setStartPicking((source) => moveTo({ mode: "picking", source, origin: source }));
		return () => {
			setStartPicking(null);
			// A destination whose read ends just now must not open over the next page
			latest.current = null;
		};
	}, [setStartPicking, moveTo]);

	// Before the browser paints, and while the pick's buttons are still blocked by the Undo
	useLayoutEffect(() => {
		if (undone && latest.current) moveTo(undone.reduce(afterUndo, latest.current));
	}, [undone, moveTo]);

	// A press on a cell. In the pick mode it takes the cell as the destination: a filled one asks first (D-3), an empty one opens
	// the copy (D-2)
	const handleCell = useCallback(
		(cell: CellRef) => {
			if (!latest.current) return pressCell(cell);
			if (latest.current.mode !== "picking") return;
			openCell(cell, (destination) => {
				if (latest.current?.mode !== "picking") return;
				const { source, origin } = latest.current;
				if (destination.entry) return moveTo({ mode: "confirming", source, origin, destination });
				moveTo(null);
				openEntry(destination, copyEntry(source, destination.target));
			});
		},
		[pressCell, openCell, openEntry, moveTo]
	);

	// Leaves the pick mode, and the source's modal returns (D-1)
	const cancelPicking = useCallback(() => {
		if (latest.current?.mode !== "picking") return;
		const { origin } = latest.current;
		moveTo(null);
		openEntry(origin);
	}, [openEntry, moveTo]);

	// Opens the copy on the destination that asked; Save will replace its entry (D-3)
	const confirmReplace = useCallback(() => {
		if (latest.current?.mode !== "confirming") return;
		const { source, destination } = latest.current;
		moveTo(null);
		openEntry(destination, copyEntry(source, destination.target));
	}, [openEntry, moveTo]);

	// Leaves the destination as it was, and the pick mode goes on (D-3)
	const cancelReplace = useCallback(() => {
		if (latest.current?.mode !== "confirming") return;
		const { source, origin } = latest.current;
		moveTo({ mode: "picking", source, origin });
	}, [moveTo]);

	return { pick, handleCell, cancelPicking, confirmReplace, cancelReplace };
}
