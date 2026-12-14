import type { Target } from "@/data/protocol-targets";

import { Button, Input, Row } from "@/components";

import { MAX_LINES, MAX_VALUE, newRow, toNumber } from "../entry-modal.utils";
import type { Day, Row as LineRow, Value } from "../entry-modal.utils";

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
	const setInput = (key: number, metricId: string, value: Value) =>
		update(key, (row) => ({ ...row, inputs: { ...row.inputs, [metricId]: value } }));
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
						{target.metrics.map((metric) =>
							metric.type === "checkbox" ? (
								<Input
									key={metric.id}
									type="checkbox"
									label={metric.label}
									column
									narrow
									checked={!!row.inputs[metric.id]}
									handler={(_, element) =>
										setInput(
											row.key,
											metric.id,
											element instanceof HTMLInputElement && element.checked
										)
									}
								/>
							) : (
								<Input
									key={metric.id}
									type="number"
									label={metric.label}
									column
									narrow
									min={0}
									max={MAX_VALUE}
									value={row.inputs[metric.id] ?? ""}
									handler={(text) => setInput(row.key, metric.id, toNumber(text, MAX_VALUE))}
								/>
							)
						)}
						{/* A future day takes no logs (M-8); a log stored there can still become a plan */}
						<Input
							type="checkbox"
							label="Done"
							column
							narrow
							checked={row.done}
							disabled={day === "future" && !row.done}
							handler={(_, element) =>
								update(row.key, (r) => ({
									...r,
									done: element instanceof HTMLInputElement && element.checked,
								}))
							}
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
