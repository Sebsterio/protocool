export const trackerCellId = (date: string, targetId: string) => `tracker-cell-${date}-${targetId}`;

export const findTrackerCell = (date: string, targetId: string) =>
	document.getElementById(trackerCellId(date, targetId)) ??
	document.querySelector(".tracker-table");
