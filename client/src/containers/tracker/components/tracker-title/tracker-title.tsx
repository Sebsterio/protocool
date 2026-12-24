import { formatMonth } from "@/utils/date";

import "./tracker-title.scss";

interface TrackerTitleProps {
	/** The day in the middle, as a local date. */
	date: string;
	/** Today's local date. */
	today: string;
	/** Brings today's column back to the middle. */
	onToday: () => void;
}

/** The month over the grid, and the way back to today (T-23). */
export const TrackerTitle = ({ date, today, onToday }: TrackerTitleProps) => (
	<div className="tracker-title">
		<h2 className="tracker-title__month">{formatMonth(date, today)}</h2>
		<button type="button" className="tracker-title__today" onClick={onToday}>
			Today
		</button>
	</div>
);
