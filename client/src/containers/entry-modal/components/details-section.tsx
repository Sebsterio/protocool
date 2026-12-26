import type { Target } from "@/data/protocol-targets";
import { useLayoutEffect, useRef } from "react";

import { Button } from "@/components";

import { MAX_LINES, newRow } from "../entry-modal.utils";
import type { Day, Row as LineRow } from "../entry-modal.utils";

import { LineInputs, LineSteps } from "./line-inputs";
import { useNumberSteps } from "./use-number-steps";

import "./details-section.scss";

interface DetailsSectionProps {
	target: Target;
	day: Day;
	rows: LineRow[];
	/** `isTyped`: a key press in a number box, which more will probably follow. */
	setRows: (update: (rows: LineRow[]) => LineRow[], isTyped: boolean) => void;
}

interface DetailsLineProps {
	target: Target;
	day: Day;
	row: LineRow;
	/** Its place in the list, from 1. */
	number: number;
	onChange: (change: (row: LineRow) => LineRow, isTyped: boolean) => void;
	onRemove: () => void;
}

const DetailsLine = ({ target, day, row, number, onChange, onRemove }: DetailsLineProps) => {
	const steps = useNumberSteps();
	return (
		<li {...steps.group}>
			<div className={`entry-lines__line entry-lines__line--${row.done ? "log" : "plan"}`}>
				<Button compact glyph="cross" aria-label={`Remove line ${number}`} handler={onRemove} />
				<LineInputs {...{ target, day, row, onChange, steps }} />
			</div>
			<LineSteps {...{ target, row, onChange, steps }} />
		</li>
	);
};

// The entry's lines (M-4 to M-9): one input per metric and a Done box each, a Remove button, and Add log / Add plan
// under the list. A ticked line is a log, an unticked one a plan.
export const DetailsSection = ({ target, day, rows, setRows }: DetailsSectionProps) => {
	const update = (key: number, change: (row: LineRow) => LineRow, isTyped: boolean) =>
		setRows((all) => all.map((row) => (row.key === key ? change(row) : row)), isTyped);
	const full = rows.length >= MAX_LINES;

	// The new line pushes these buttons down: they stay in reach for the next one (M-6)
	const addButtons = useRef<HTMLDivElement>(null);
	const hasAdded = useRef(false);
	useLayoutEffect(() => {
		if (!hasAdded.current) return;
		hasAdded.current = false;
		addButtons.current?.scrollIntoView?.({ block: "nearest" }); // jsdom has none
	}, [rows.length]);
	const add = (done: boolean) => {
		if (full) return;
		hasAdded.current = true;
		setRows((all) => (all.length < MAX_LINES ? [...all, newRow(target, done)] : all), false);
	};

	return (
		<>
			<ul className="entry-lines" aria-label="Details">
				{rows.map((row, index) => (
					<DetailsLine
						key={row.key}
						target={target}
						day={day}
						row={row}
						number={index + 1}
						onChange={(change, isTyped) => update(row.key, change, isTyped)}
						onRemove={() => setRows((all) => all.filter((r) => r.key !== row.key), false)}
					/>
				))}
			</ul>

			{/* Add log on today and past days, Add plan on today and future days (M-6) */}
			<div className="entry-lines__add" ref={addButtons}>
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
