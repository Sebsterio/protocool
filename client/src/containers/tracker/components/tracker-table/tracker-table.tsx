import { useLayoutEffect, useRef, useState } from "react";
import type { Dispatch, HTMLAttributes, ReactNode, RefObject, SetStateAction } from "react";
import { flushSync } from "react-dom";

import { sizeStyles } from "../../tracker.sizes";
import type { TrackerSizes } from "../../tracker.sizes";
import { columnsInView } from "../../tracker.utils";
import type { ColumnRange } from "../../tracker.utils";

import "./tracker-table.scss";

// NOTE: Using fakePadding html element instead of CSS padding prop
// due to tableSide having {position: sticky};

interface TrackerTableProps {
	sideColumn: ReactNode;
	children?: ReactNode;
	tableRef: RefObject<HTMLDivElement | null>;
	setFirstDayRendered: Dispatch<SetStateAction<number>>;
	/** Told which columns are in full view, whenever that may have changed. */
	setInView: Dispatch<SetStateAction<ColumnRange | null>>;
	/** Told which column is in the middle of the view. */
	setMiddle: Dispatch<SetStateAction<number>>;
	/** Each time it changes, the middle column goes to the middle of the view. */
	centredCount: number;
	sizes: TrackerSizes;
	/** There is a cell for the keyboard to go to. */
	hasCells: boolean;
	/** The names that give the side column its width are still loading (T-4). */
	isSideLoading: boolean;
	/** A pick mode is on (D-1, D-7). */
	isPicking: boolean;
	/** The keyboard's way around the cells. */
	handlers: Pick<HTMLAttributes<HTMLElement>, "onFocus" | "onBlur" | "onKeyDown">;
}

const TrackerTable = ({
	sideColumn,
	children,
	tableRef,
	setFirstDayRendered,
	setInView,
	setMiddle,
	centredCount,
	sizes,
	hasCells,
	handlers,
	isPicking,
	isSideLoading,
}: TrackerTableProps) => {
	const { cellWidth } = sizes;
	const TABLE_X_PADDING = 15 * cellWidth;
	const SCROLL_X_THRESHOLD = cellWidth;
	const SCROLL_X_THRESHOLD_NEAR_EDGE = 300;

	const [paddingLeft, setPaddingLeft] = useState(TABLE_X_PADDING);
	const [paddingRight, setPaddingRight] = useState(TABLE_X_PADDING);

	const [lastCentred, setLastCentred] = useState(centredCount);
	if (centredCount !== lastCentred) {
		setLastCentred(centredCount);
		setPaddingLeft(TABLE_X_PADDING);
		setPaddingRight(TABLE_X_PADDING);
	}
	useLayoutEffect(() => {
		const table = tableRef.current;
		if (table) table.scrollLeft = (table.scrollWidth - table.offsetWidth) / 2;
	}, [centredCount, tableRef]);

	// ------------------------- View ----------------------------

	const side = useRef<HTMLDivElement>(null);
	const sideWidth = useRef<number>(null);

	// The day in the middle stays there when the side column gets wider or narrower (T-4)
	const keepMiddle = () => {
		if (!tableRef.current || !side.current) return;
		const width = side.current.offsetWidth;
		const lastWidth = sideWidth.current ?? width;
		const shift = Math.trunc((width - lastWidth) / 2);
		// Even a write that changes nothing would stop a scroll in progress
		if (shift) tableRef.current.scrollLeft += shift;
		sideWidth.current = lastWidth + 2 * shift; // an odd pixel counts the next time
	};

	const updateInView = () => {
		const table = tableRef.current;
		if (!table || !side.current) return;
		const start = paddingLeft - table.scrollLeft;
		const viewWidth = table.clientWidth - side.current.offsetWidth;
		setMiddle(Math.max(0, Math.floor((viewWidth / 2 - start) / cellWidth)));
		const next = columnsInView(start, viewWidth, cellWidth);
		setInView((last) => (last?.first === next?.first && last?.last === next?.last ? last : next));
	};

	// After every render, because each can move the columns, and on a resize, which may render nothing
	useLayoutEffect(() => {
		const update = () => {
			keepMiddle();
			updateInView();
		};
		update();
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	});

	// ------------------------- Scroll --------------------------

	const handleScroll = () => {
		const table = tableRef.current;
		if (!table) return;
		updateInView();
		const scrollRange = table.scrollWidth - table.offsetWidth;
		let days = 0; // how far the cols move, in the end
		let paddingSteps = 0;

		// Near the table's edge: "shift" cols by as many as fill the space &&
		// jump-scroll by their width to appear static in relation to cols
		const jump = (sign: number, space: number) => {
			const steps = sign * Math.ceil(space / cellWidth);
			days += steps;
			table.scrollLeft -= steps * cellWidth;
		};
		const spaceRight = scrollRange - table.scrollLeft;
		if (table.scrollLeft < SCROLL_X_THRESHOLD_NEAR_EDGE)
			jump(-1, SCROLL_X_THRESHOLD_NEAR_EDGE - table.scrollLeft);
		else if (spaceRight < SCROLL_X_THRESHOLD_NEAR_EDGE)
			jump(1, SCROLL_X_THRESHOLD_NEAR_EDGE - spaceRight);

		// Near the tableContent's edge (i.e. getting near fakePadding), also after a jump: "shift" cols by a number of steps &&
		// adjust fakePadding to keep tableContent within visible part of table
		const moveContent = (sign: number, buffer: number) => {
			paddingSteps = sign * (Math.abs(Math.ceil(buffer / cellWidth)) + 1);
			days += paddingSteps;
		};
		// Width of tableContent sections that aren't visible on either side
		const bufferLeft = table.scrollLeft - paddingLeft;
		const bufferRight = scrollRange - table.scrollLeft - paddingRight;
		if (bufferLeft < SCROLL_X_THRESHOLD) moveContent(-1, bufferLeft);
		else if (bufferRight < SCROLL_X_THRESHOLD) moveContent(1, bufferRight);

		if (!days && !paddingSteps) return;
		// Drawn at once, and with every day in view: a key pressed before a later render would find the cells in the wrong
		// place, and a focused cell that isn't drawn loses the focus
		flushSync(() => {
			setFirstDayRendered((firstDayRendered) => firstDayRendered + days);
			setPaddingLeft(paddingLeft + paddingSteps * cellWidth);
			setPaddingRight(paddingRight - paddingSteps * cellWidth);
		});
	};

	// ------------------------- Render --------------------------

	return (
		<div
			className={`tracker-table ${isPicking ? "tracker-table--picking" : ""}`}
			// Hidden, or the days would jump aside when the names come (#153)
			style={{ ...sizeStyles(sizes), visibility: isSideLoading ? "hidden" : undefined }}
			ref={tableRef}
			onScroll={handleScroll}
			role="region"
			aria-label="Tracker table"
			// Tab goes to a cell instead, if there is one (A-7). The table still takes the focus of a cell that is gone
			tabIndex={hasCells ? -1 : 0}
			{...handlers}
		>
			<div className="tracker-table__side" ref={side}>
				{sideColumn}
			</div>

			<div className="tracker-table__fake-padding" style={{ width: paddingLeft + "px" }}></div>

			<div className="tracker-table__content">{children}</div>

			<div className="tracker-table__fake-padding" style={{ width: paddingRight + "px" }}></div>
		</div>
	);
};

export default TrackerTable;
