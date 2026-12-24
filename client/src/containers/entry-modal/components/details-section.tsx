import type { Target } from "@/data/protocol-targets";

import { Button, Row } from "@/components";

import { MAX_LINES, newRow } from "../entry-modal.utils";
import type { Day, Row as LineRow } from "../entry-modal.utils";

import { LineInputs } from "./line-inputs";

import "./details-section.scss";

interface DetailsSectionProps {
	target: Target;
	day: Day;
	rows: LineRow[];
	setRows: (update: (rows: LineRow[]) => LineRow[]) => void;
}

// The entry's lines (M-4 to M-9): one input per metric and a Done box each, a Remove button, and Add log / Add plan
// under the list. A ticked line is a log, an unticked one a plan.
export const DetailsSection = ({ target, day, rows, setRows }: DetailsSectionProps) => {
	const update = (key: number, change: (row: LineRow) => LineRow) =>
		setRows((all) => all.map((row) => (row.key === key ? change(row) : row)));
	const add = (done: boolean) =>
		setRows((all) => (all.length < MAX_LINES ? [...all, newRow(target, done)] : all));
	const full = rows.length >= MAX_LINES;

	return (
		<>
			<ul className="entry-lines" aria-label="Details">
				{rows.map((row, index) => (
					<li
						key={row.key}
						className={`entry-lines__line entry-lines__line--${row.done ? "log" : "plan"}`}
					>
						<LineInputs
							target={target}
							day={day}
							row={row}
							onChange={(change) => update(row.key, change)}
						/>
						<Button
							compact
							text="×"
							aria-label={`Remove line ${index + 1}`}
							handler={() => setRows((all) => all.filter((r) => r.key !== row.key))}
						/>
					</li>
				))}
			</ul>

			{/* Add log on today and past days, Add plan on today and future days (M-6) */}
			<Row center>
				{day !== "future" && <Button text="Add log" handler={() => add(true)} disabled={full} />}
				{day !== "past" && <Button text="Add plan" handler={() => add(false)} disabled={full} />}
			</Row>
		</>
	);
};

export default DetailsSection;
