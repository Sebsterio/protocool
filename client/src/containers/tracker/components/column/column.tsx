import type { ReactNode } from "react";

import "./column.scss";

interface ColumnProps {
	head: ReactNode[];
	body: ReactNode[];
	isToday?: boolean;
	isSide?: boolean;
	/** The side column is wide enough for the targets' names (T-4). */
	isExpanded?: boolean;
}

const Column = ({ head, body, isToday, isSide, isExpanded }: ColumnProps) => {
	let classes = "tracker-column";
	if (isToday) classes += " tracker-column--today";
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

			<div className="tracker-column__body">
				{body.map((cell, i) => (
					<div className="tracker-column__cell" key={i}>
						{cell}
					</div>
				))}
			</div>
		</div>
	);
};

export default Column;
