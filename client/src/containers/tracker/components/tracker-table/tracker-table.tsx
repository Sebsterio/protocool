import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";

import { columnsInView } from "../../tracker.utils";
import type { ColumnRange } from "../../tracker.utils";

import "./tracker-table.scss";

// NOTE: Using fakePadding html element instead of CSS padding prop
// due to tableSide having {position: sticky};
// TODO: use {transform: translate} on tableContent

interface TrackerTableProps {
	sideColumn: ReactNode;
	children?: ReactNode;
	tableRef: RefObject<HTMLDivElement | null>;
	setFirstDayRendered: Dispatch<SetStateAction<number>>;
	/** Told which columns are in full view, whenever that may have changed. */
	setInView: Dispatch<SetStateAction<ColumnRange | null>>;
	cellSize: number;
}

const TrackerTable = ({
	sideColumn,
	children,
	tableRef,
	setFirstDayRendered,
	setInView,
	cellSize,
}: TrackerTableProps) => {
	const TABLE_X_PADDING = 15 * cellSize;
	const SCROLL_X_THRESHOLD = cellSize;
	const SCROLL_X_THRESHOLD_NEAR_EDGE = 300;

	const [hasRendered, setHasRendered] = useState(false);
	const [paddingLeft, setPaddingLeft] = useState(TABLE_X_PADDING);
	const [paddingRight, setPaddingRight] = useState(TABLE_X_PADDING);

	// After first render, center scroll
	useEffect(() => {
		const table = tableRef.current;
		if (!table) return;
		table.scrollLeft = (table.scrollWidth - table.offsetWidth) / 2;
		setHasRendered(true);
	}, [hasRendered, tableRef]);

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
		const next = columnsInView(
			paddingLeft - table.scrollLeft,
			table.clientWidth - side.current.offsetWidth,
			cellSize
		);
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

	// "Shift" cols by as many as fill the space &&
	// jump-scroll by their width to appear static in relation cols
	const fakeScroll = (sign: number, space: number) => {
		const stepsToShift = sign * Math.abs(Math.ceil(space / cellSize));
		setFirstDayRendered((firstDayRendered) => firstDayRendered + stepsToShift * 1);
		if (tableRef.current) tableRef.current.scrollLeft -= stepsToShift * cellSize;
	};

	// "Shift" cols by a number of steps &&
	// adjust fakePadding to keep tableContent within visible part of table
	const moveContent = (sign: number, buffer: number) => {
		const stepsToShift = sign * (Math.abs(Math.ceil(buffer / cellSize)) + 1);
		setFirstDayRendered((firstDayRendered) => firstDayRendered + stepsToShift);
		setPaddingLeft(paddingLeft + stepsToShift * cellSize);
		setPaddingRight(paddingRight - stepsToShift * cellSize);
	};

	const handleScroll = () => {
		if (!tableRef.current) return;
		updateInView();
		const { scrollLeft, offsetWidth, scrollWidth } = tableRef.current;
		const scrollRight = scrollWidth - offsetWidth - scrollLeft;

		// Scrolling near table edge
		if (scrollLeft < SCROLL_X_THRESHOLD_NEAR_EDGE) {
			const surplusSpace = SCROLL_X_THRESHOLD_NEAR_EDGE - scrollLeft;
			fakeScroll(-1, surplusSpace);
		} else if (scrollRight < SCROLL_X_THRESHOLD_NEAR_EDGE) {
			const surplusSpace = SCROLL_X_THRESHOLD_NEAR_EDGE - scrollRight;
			fakeScroll(1, surplusSpace);
		}

		// Scrolling near tableContent edge (i.e. getting near fakePadding)
		else {
			// Width of tableContent sections that aren't visible on either side
			const bufferLeft = scrollLeft - paddingLeft;
			const bufferRight = scrollRight - paddingRight;

			if (bufferLeft < SCROLL_X_THRESHOLD) moveContent(-1, bufferLeft);
			else if (bufferRight < SCROLL_X_THRESHOLD) moveContent(1, bufferRight);
		}
	};

	// ------------------------- Render --------------------------

	return (
		<div
			className="tracker-table"
			ref={tableRef}
			onScroll={handleScroll}
			role="region"
			aria-label="Tracker table"
			tabIndex={0}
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
