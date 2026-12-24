import type { Target } from "@/data/protocol-targets";

import { Input } from "@/components";

import { MAX_VALUE, toNumber } from "../entry-modal.utils";
import type { Day, Row as LineRow, Value } from "../entry-modal.utils";

interface LineInputsProps {
	target: Target;
	day: Day;
	row: LineRow;
	/** `isTyped`: a key press in a number box, which more will probably follow. */
	onChange: (change: (row: LineRow) => LineRow, isTyped: boolean) => void;
}

/** One line's inputs: one per metric, and the Done box (M-4 to M-8). */
export const LineInputs = ({ target, day, row, onChange }: LineInputsProps) => {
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
						narrow
						min={0}
						max={MAX_VALUE}
						value={row.inputs[metric.id] ?? ""}
						handler={(text) => setInput(metric.id, toNumber(text, MAX_VALUE), true)}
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
