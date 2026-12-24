import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { revealTrackerCell } from "@/utils/tracker-cell";

import { DOUBLE_PRESS_MS } from "./tracker.utils";

/**
 * Scrolls the selected pill into view as it is selected, and as it grows for new lines (T-16). Not when it is drawn again
 * because the user scrolls back to it, nor when it grows out of sight: that would take the grid away from them.
 */
export const useRevealSelected = (
	pill: RefObject<HTMLButtonElement | null>,
	isSelected: boolean,
	lineCount: number
) => {
	const last = useRef({ isSelected, lineCount });
	useEffect(() => {
		const { isSelected: wasSelected, lineCount: lastCount } = last.current;
		last.current = { isSelected, lineCount };
		const table = pill.current?.closest(".tracker-table");
		if (!pill.current || !table || !isSelected) return;
		if (wasSelected) {
			if (lineCount > lastCount && isInSight(pill.current, table)) revealTrackerCell(pill.current);
			return;
		}
		// Not at once: the second press of a double press must still find the pill (T-14)
		const { scrollLeft, scrollTop } = table;
		const timer = setTimeout(() => {
			const hasScrolled = table.scrollLeft !== scrollLeft || table.scrollTop !== scrollTop;
			if (pill.current && !hasScrolled) revealTrackerCell(pill.current);
		}, DOUBLE_PRESS_MS);
		return () => clearTimeout(timer);
	}, [pill, isSelected, lineCount]);
};

const isInSight = (element: Element, table: Element) => {
	const [box, view] = [element.getBoundingClientRect(), table.getBoundingClientRect()];
	return (
		box.right > view.left && box.left < view.right && box.bottom > view.top && box.top < view.bottom
	);
};
