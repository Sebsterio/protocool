import { useModal } from "@/contexts/modal";
import type { CellRef, OpenedCell, SourceCell } from "@/contexts/modal";
import { copyEntry } from "@/data/entry-utils";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

/** The user picks a destination (D-1). */
interface Picking {
	mode: "picking";
	source: SourceCell;
}
/** The picked destination already holds an entry, until the user confirms (D-3). */
interface Confirming {
	mode: "confirming";
	source: SourceCell;
	destination: OpenedCell;
}
type Pick = Picking | Confirming;

/**
 * Duplicate's pick mode and its confirmation (D-1 to D-3). They are the Tracker's own state, so leaving the Tracker
 * ends them, and the source's modal doesn't return.
 */
export function useDuplicate() {
	const { openCell, openEntry, setStartPicking } = useModal();
	const [pick, setPick] = useState<Pick | null>(null);
	// The same state, already before it renders: a click or a read's result in between must not act on the old one
	const latest = useRef<Pick | null>(null);
	const moveTo = useCallback((next: Pick | null) => {
		latest.current = next;
		setPick(next);
	}, []);

	// The Entry modal starts the pick mode through this. A layout effect, so that it ends as the Tracker leaves
	useLayoutEffect(() => {
		setStartPicking((source) => moveTo({ mode: "picking", source }));
		return () => {
			setStartPicking(null);
			// A destination whose read ends just now must not open over the next page
			latest.current = null;
		};
	}, [setStartPicking, moveTo]);

	// Opens the cell, or in the pick mode takes it as the destination: a filled one asks first (D-3), an empty one opens
	// the copy (D-2)
	const handleCell = useCallback(
		(cell: CellRef) => {
			if (!latest.current) return openCell(cell);
			if (latest.current.mode !== "picking") return;
			openCell(cell, (destination) => {
				if (latest.current?.mode !== "picking") return;
				const { source } = latest.current;
				if (destination.entry) return moveTo({ mode: "confirming", source, destination });
				moveTo(null);
				openEntry(destination, copyEntry(source, destination.target));
			});
		},
		[openCell, openEntry, moveTo]
	);

	// Leaves the pick mode, and the source's modal returns (D-1)
	const cancelPicking = useCallback(() => {
		if (latest.current?.mode !== "picking") return;
		const { source } = latest.current;
		moveTo(null);
		openEntry(source);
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
		moveTo({ mode: "picking", source: latest.current.source });
	}, [moveTo]);

	return { pick, handleCell, cancelPicking, confirmReplace, cancelReplace };
}
