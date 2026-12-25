import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { revealTrackerCell } from "@/utils/tracker-cell";

import { DOUBLE_PRESS_MS } from "./tracker.utils";

/**
 * Scrolls the selected pill into view as it is selected, and as it grows for new lines (T-16). Not when it is drawn again
 * because the user scrolls back to it, nor when it grows out of sight, nor for the lines of an
 * entry that loads later than the wait below (provisional, #374): that would take the grid away from them.
 */
export const useRevealSelected = (
	pill: RefObject<HTMLButtonElement | null>,
	isSelected: boolean,
	lineCount: number
) => {
	// Apart from the lines, whose change must not end the wait: an entry can load in the meantime
	const wasDrawnSelected = useRef(isSelected);
	useEffect(() => {
		// The pill is drawn again, and was selected already
		if (wasDrawnSelected.current) {
			wasDrawnSelected.current = isSelected;
			return;
		}
		if (!pill.current?.closest(".tracker-table") || !isSelected) return;
		// Not at once: the second press of a double press must still find the pill (T-14)
		const button = pill.current;
		// The cell's place on the screen. Not the table's scroll position, which also changes when more days are drawn, nor
		// the pill's place, which moves as the pill grows
		const cell = button.closest(".tracker-column__cell") ?? button;
		const { left, top } = cell.getBoundingClientRect();
		let timer: ReturnType<typeof setTimeout>;
		const start = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const box = cell.getBoundingClientRect();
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
	}, [pill, isSelected]);

	const last = useRef({ isSelected, lineCount });
	useEffect(() => {
		const { isSelected: wasSelected, lineCount: lastCount } = last.current;
		last.current = { isSelected, lineCount };
		const table = pill.current?.closest(".tracker-table");
		if (!pill.current || !table || !isSelected || !wasSelected) return;
		// From none, the pill has room for them, or its entry has loaded
		const hasGrown = lastCount > 0 && lineCount > lastCount;
		if (hasGrown && isInSight(pill.current, table)) revealTrackerCell(pill.current);
	}, [pill, isSelected, lineCount]);
};

const isInSight = (element: Element, table: Element) => {
	const [box, view] = [element.getBoundingClientRect(), table.getBoundingClientRect()];
	return (
		box.right > view.left && box.left < view.right && box.bottom > view.top && box.top < view.bottom
	);
};

/** As in tracker-table.scss: on others, the room for the sync status is more than the bar grows by. */
const LOW_SCREEN = "(max-height: 30rem)";

/** On a low screen, scrolls the selected pill clear of the quick bar again as the bar gets higher (T-16). */
export const useRevealAboveBar = (bar: RefObject<HTMLElement | null>) => {
	useEffect(() => {
		if (!bar.current || typeof ResizeObserver === "undefined") return; // jsdom has none
		let lastHeight = Infinity;
		const observer = new ResizeObserver(([entry]) => {
			const { height } = entry!.target.getBoundingClientRect();
			const isHigher = height > lastHeight;
			lastHeight = height;
			if (!isHigher || !matchMedia(LOW_SCREEN).matches) return;
			const pill = document.querySelector<HTMLElement>(".pill--selected");
			const table = pill?.closest(".tracker-table");
			if (pill && table && isInSight(pill, table)) revealTrackerCell(pill);
		});
		observer.observe(bar.current);
		return () => observer.disconnect();
	}, [bar]);
};
