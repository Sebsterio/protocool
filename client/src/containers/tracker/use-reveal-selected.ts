import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { revealTrackerCell } from "@/utils/tracker-cell";

import { DOUBLE_PRESS_MS } from "./tracker.utils";

/**
 * Scrolls the selected pill into view as it is selected, and as it grows for new lines (T-16). Not when it is drawn again
 * because the user scrolls back to it, nor when it grows out of sight or for the lines of an
 * entry that has only now loaded: that would take the grid away from them.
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
			// From none, the pill has room for them, or its entry has loaded
			const hasGrown = lastCount > 0 && lineCount > lastCount;
			if (hasGrown && isInSight(pill.current, table)) revealTrackerCell(pill.current);
			return;
		}
		// Not at once: the second press of a double press must still find the pill (T-14)
		const button = pill.current;
		// Its place on the screen, not the table's scroll position: that also changes when more days are drawn
		const { left, top } = button.getBoundingClientRect();
		let timer: ReturnType<typeof setTimeout>;
		const start = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const box = button.getBoundingClientRect();
				const hasScrolled = Math.abs(box.left - left) > 1 || Math.abs(box.top - top) > 1;
				if (!hasScrolled) revealTrackerCell(button);
			}, DOUBLE_PRESS_MS);
		};
		// Nor while that press is held
		const hold = () => clearTimeout(timer);
		start();
		button.addEventListener("pointerdown", hold);
		button.addEventListener("pointerup", start);
		button.addEventListener("pointercancel", start);
		return () => {
			clearTimeout(timer);
			button.removeEventListener("pointerdown", hold);
			button.removeEventListener("pointerup", start);
			button.removeEventListener("pointercancel", start);
		};
	}, [pill, isSelected, lineCount]);
};

const isInSight = (element: Element, table: Element) => {
	const [box, view] = [element.getBoundingClientRect(), table.getBoundingClientRect()];
	return (
		box.right > view.left && box.left < view.right && box.bottom > view.top && box.top < view.bottom
	);
};
