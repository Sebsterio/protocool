import type { MouseEvent } from "react";

import { Button, Input, Row, Stack, Table } from "@/components";
import type { InputTarget } from "@/components/input/input";

import {
	LIMITS,
	getSplicedArray,
	getUpdatedArray,
	getValueFromInput,
	newLevel,
} from "../protocol-target-menu.utils";
import type { Level } from "../protocol-target-menu.utils";

interface LevelsSectionProps {
	levels: Level[];
	setLevels: (levels: Level[]) => void;
}

export const LevelsSection = ({ levels, setLevels }: LevelsSectionProps) => {
	// Push a new template level to levels
	const addLevel = (e: MouseEvent) => {
		e.preventDefault();
		setLevels([...levels, newLevel(levels)]);
	};

	// Remove levels item with corresponding index
	const removeLevel = (e: MouseEvent<HTMLButtonElement>) => {
		e.preventDefault();
		// currentTarget is the "-" button itself, which carries the data-index (target could be a child element)
		const index = e.currentTarget.dataset.index;
		setLevels(getSplicedArray(levels, index));
	};

	// Modify level prop value if valid
	const updateLevel = (type: string, value: string, target: InputTarget) => {
		const { name, dataset } = target;
		const checked = target instanceof HTMLInputElement && target.checked;
		const { index } = dataset;
		const newValue = getValueFromInput(type, checked, value);
		// Labels are checked for repeats at Save (validateTarget), so a label can grow through another's prefix
		setLevels(getUpdatedArray(levels, index, name, newValue));
	};

	// ---------------------- Render -----------------------

	const LevelInput = (
		name: string,
		type: string,
		value: string | number,
		i: number,
		max?: number
	) => (
		<Input
			key={name}
			type={type}
			name={name}
			aria-label={`Level ${i + 1} ${name}`}
			value={value}
			max={max}
			emptyIsZero
			data={["index", i]}
			handler={(text, target) => updateLevel(type, text, target)}
		/>
	);

	const getTableRow = (level: Level, i: number) => {
		const { label, intensity, recovery } = level;
		return [
			<Button
				key="remove"
				text="-"
				aria-label={`Remove level ${i + 1}`}
				handler={removeLevel}
				data={["index", i]}
			/>,
			LevelInput("label", "text", label, i),
			LevelInput("intensity", "number", intensity, i, LIMITS.intensity),
			LevelInput("recovery", "number", recovery, i, LIMITS.recovery),
		];
	};

	return (
		<Stack compact>
			<Row center>
				{!!levels.length && (
					<Table
						emptyCornerCell
						headCells={["Label", "Intensity", "Recovery"]}
						bodyRows={levels.map((level, i) => getTableRow(level, i))}
					/>
				)}
			</Row>
			<Row>
				<Button text="New level" handler={addLevel} disabled={levels.length >= LIMITS.levels} />
			</Row>
		</Stack>
	);
};

export default LevelsSection;
