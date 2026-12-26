import type { CellRef } from "@/contexts/modal";
import { useCallback, useState } from "react";

import { isSameCell } from "./tracker.utils";

/**
 * What points at a cell: the keyboard's focus, a mouse that moves, or a still mouse that a cell has come under, as while
 * the grid scrolls.
 */
export type AimSource = "focus" | "move" | "enter";

/**
 * The one cell that shows where an entry would go in the pick mode (D-1). The last input wins, but a still mouse doesn't
 * take it from the keyboard, whose arrow keys scroll the grid too.
 */
export function useAim() {
	const [aim, setAim] = useState<{ cell: CellRef; source: AimSource } | null>(null);
	const aimAt = useCallback((cell: CellRef, source: AimSource) => {
		setAim((last) => {
			if (source === "enter" && last?.source === "focus") return last;
			return last?.source === source && isSameCell(last.cell, cell) ? last : { cell, source };
		});
	}, []);
	/** The mouse or the focus has left the cell. */
	const leave = useCallback((cell: CellRef) => {
		setAim((last) => (last && isSameCell(last.cell, cell) ? null : last));
	}, []);
	return { aimed: aim?.cell ?? null, aimAt, leave };
}
