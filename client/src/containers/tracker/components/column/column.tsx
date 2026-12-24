import type { HTMLAttributes, ReactNode } from "react";

import "./column.scss";

interface ColumnProps {
	head: ReactNode[];
	body: ReactNode[];
	isToday?: boolean;
	isSide?: boolean;
	/** The selected cell is in this column, whose head grows (T-17). */
	isSelected?: boolean;
	/** Its index. */
	selectedCell?: number;
	/** The side column is wide enough for the targets' names (T-4). */
	isExpanded?: boolean;
	/** Makes the cells grid cells with these ids. */
	gridCellIds?: string[];
	bodyProps?: HTMLAttributes<HTMLElement>;
}

const Column = ({
	head,
	body,
	isToday,
	isSide,
	isSelected,
	selectedCell,
	isExpanded,
	gridCellIds,
	bodyProps,
}: ColumnProps) => {
	let classes = "tracker-column";
	if (isToday) classes += " tracker-column--today";
	if (isSelected) classes += " tracker-column--selected";
	if (isSide) classes += " tracker-column--side";
	if (isExpanded) classes += " tracker-column--expanded";

	return (
		<div className={classes}>
			<div className="tracker-column__head">
				{head.map((item, i) => (
					<span className="tracker-column__head-item" key={i}>
						{item}
					</span>
				))}
			</div>

			<div className="tracker-column__body" {...bodyProps}>
				{body.map((cell, i) => (
					<div
						className="tracker-column__cell"
						key={i}
						{...(gridCellIds && {
							role: "gridcell",
							id: gridCellIds[i],
							"aria-selected": i === selectedCell || undefined,
						})}
					>
						{cell}
					</div>
				))}
			</div>
		</div>
	);
};

export default Column;
