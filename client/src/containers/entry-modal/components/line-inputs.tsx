import { maxValue } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";

import { Input } from "@/components";

import { toNumber } from "../entry-modal.utils";
import type { Day, Row as LineRow, Value } from "../entry-modal.utils";

import { LARGE_KEY_STEP, NumberSteps, stepValue } from "./number-steps";
import type { NumberStepsState } from "./use-number-steps";

interface LineInputsProps {
	target: Target;
	day: Day;
	row: LineRow;
	/** `isTyped`: a key press in a number box, which more will probably follow. */
	onChange: (change: (row: LineRow) => LineRow, isTyped: boolean) => void;
	/** Which box the step buttons are for (M-31); `LineSteps` shows them. */
	steps: NumberStepsState;
}

/** One line's inputs: one per metric, and the Done box (M-4 to M-8). */
export const LineInputs = ({ target, day, row, onChange, steps }: LineInputsProps) => {
	const setInput = (metricId: string, value: Value, isTyped = false) =>
		onChange((r) => ({ ...r, inputs: { ...r.inputs, [metricId]: value } }), isTyped);

	return (
		<>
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
							setInput(metric.id, element instanceof HTMLInputElement && element.checked)
						}
					/>
				) : (
					<Input
						key={metric.id}
						type="number"
						label={metric.label}
						column
						// A number can still hold a value from when it was a large one (P-27)
						narrow={
							metric.type === "number" && !(Number(row.inputs[metric.id]) > maxValue("number"))
						}
						min={0}
						max={maxValue(metric.type)}
						step={metric.type === "large-number" ? LARGE_KEY_STEP : undefined}
						{...steps.box(metric.id)}
						value={row.inputs[metric.id] ?? ""}
						handler={(text) => setInput(metric.id, toNumber(text), true)}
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
					onChange(
						(r) => ({ ...r, done: element instanceof HTMLInputElement && element.checked }),
						false
					)
				}
			/>
		</>
	);
};

/** The step buttons for the line's number box that was tapped last, if any (M-31). */
export const LineSteps = ({
	target,
	row,
	onChange,
	steps,
}: Pick<LineInputsProps, "target" | "row" | "onChange" | "steps">) => {
	const metric = target.metrics.find(({ id }) => id === steps.activeId);
	if (!metric || metric.type === "checkbox") return null;
	const max = maxValue(metric.type);
	return (
		<NumberSteps
			key={metric.id}
			label={metric.label}
			type={metric.type}
			value={row.inputs[metric.id]}
			max={max}
			onStep={(step) =>
				onChange((r) => {
					const value = stepValue(r.inputs[metric.id], step, max);
					return { ...r, inputs: { ...r.inputs, [metric.id]: value } };
				}, true)
			}
		/>
	);
};
