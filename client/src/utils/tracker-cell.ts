export const trackerCellId = (date: string, targetId: string) => `tracker-cell-${date}-${targetId}`;

/** The grid cell around that button. */
export const trackerGridCellId = (date: string, targetId: string) =>
	`${trackerCellId(date, targetId)}-cell`;

/** Only the days near the view are drawn. */
export const isTrackerCellDrawn = (date: string, targetId: string) =>
	!!document.getElementById(trackerCellId(date, targetId));

/** The cell's button, or the table when the cell isn't drawn. */
export const findTrackerCell = (date: string, targetId: string) =>
	document.getElementById(trackerCellId(date, targetId)) ??
	document.querySelector(".tracker-table");

/** How far to scroll so that `start` to `end` is inside the view: 0 when it is, and otherwise the least that will do. */
export const scrollDistance = (start: number, end: number, viewStart: number, viewEnd: number) => {
	if (start < viewStart) return start - viewStart;
	return end > viewEnd ? Math.min(end - viewEnd, start - viewStart) : 0;
};

/**
 * Scrolls the tracker just far enough to show a cell or a row header in full, clear of the target column, the dates and the
 * sync status. `offsetX` is for a cell that isn't drawn: how far it would be to the right of `element`.
 */
export const revealTrackerCell = (element: HTMLElement, offsetX = 0) => {
	const table = element.closest(".tracker-table");
	const side = table?.querySelector(".tracker-table__side");
	if (!table || !side) return;

	// The button is a little smaller than its cell, and larger while the pointer is on it. The selected one is larger, and
	// shows in full (T-16)
	const isSelected = element.matches(".pill--selected");
	const box = isSelected ? element : (element.closest(".tracker-column__cell") ?? element);
	const cell = box.getBoundingClientRect();
	const view = table.getBoundingClientRect();
	const top = view.top + (parseFloat(getComputedStyle(element).scrollMarginTop) || 0);
	const bottom =
		view.top + table.clientHeight - (parseFloat(getComputedStyle(table).scrollPaddingBottom) || 0);
	const y = scrollDistance(cell.top, cell.bottom, top, bottom);
	// The target column is always in view
	const x = side.contains(element)
		? 0
		: scrollDistance(
				cell.left + offsetX,
				cell.right + offsetX,
				side.getBoundingClientRect().right,
				view.left + table.clientWidth
			);
	if (y) table.scrollTop += y;
	if (x) table.scrollLeft += x;
};

/** Focuses a cell or a row header. The browser's own scrolling would put it in the middle, and move the days with it. */
export const focusTrackerCell = (element: HTMLElement) => {
	element.focus({ preventScroll: true });
	revealTrackerCell(element);
};
