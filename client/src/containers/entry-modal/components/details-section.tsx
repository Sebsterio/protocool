import type { Target } from "@/data/protocol-targets";

import { Button } from "@/components";

import { MAX_LINES, newRow } from "../entry-modal.utils";
import type { Day, Row as LineRow } from "../entry-modal.utils";

import { LineInputs } from "./line-inputs";

import "./details-section.scss";

interface DetailsSectionProps {
	target: Target;
	day: Day;
	rows: LineRow[];
	/** `isTyped`: a key press in a number box, which more will probably follow. */
	setRows: (update: (rows: LineRow[]) => LineRow[], isTyped: boolean) => void;
}

// The entry's lines (M-4 to M-9): one input per metric and a Done box each, a Remove button, and Add log / Add plan
// under the list. A ticked line is a log, an unticked one a plan.
export const DetailsSection = ({ target, day, rows, setRows }: DetailsSectionProps) => {
	const update = (key: number, change: (row: LineRow) => LineRow, isTyped: boolean) =>
		setRows((all) => all.map((row) => (row.key === key ? change(row) : row)), isTyped);
	const add = (done: boolean) =>
		setRows((all) => (all.length < MAX_LINES ? [...all, newRow(target, done)] : all), false);
	const full = rows.length >= MAX_LINES;

	return (
		<>
			<ul className="entry-lines" aria-label="Details">
				{rows.map((row, index) => (
					<li
						key={row.key}
						className={`entry-lines__line entry-lines__line--${row.done ? "log" : "plan"}`}
					>
						<Button
							compact
							text="×"
							aria-label={`Remove line ${index + 1}`}
							handler={() => setRows((all) => all.filter((r) => r.key !== row.key), false)}
						/>
						<LineInputs
							target={target}
							day={day}
							row={row}
							onChange={(change, isTyped) => update(row.key, change, isTyped)}
						/>
					</li>
				))}
			</ul>

			{/* Add log on today and past days, Add plan on today and future days (M-6) */}
			<div className="entry-lines__add">
				{day !== "future" && (
					<Button outlined glyph="add" text="Add log" handler={() => add(true)} disabled={full} />
				)}
				{day !== "past" && (
					<Button outlined glyph="add" text="Add plan" handler={() => add(false)} disabled={full} />
				)}
			</div>
		</>
	);
};

export default DetailsSection;
