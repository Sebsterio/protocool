import {
	PRESS_FUNCTIONS,
	SECOND_PRESS_FUNCTIONS,
	saveAppearance,
	useAppearance,
} from "@/data/appearance";
import type { SecondPressFunction } from "@/data/appearance";
import { useId } from "react";

const NAMES: Record<SecondPressFunction, string> = {
	deselect: "Deselect",
	cycleLevel: "Cycle level",
	doneAll: "Done all",
	doneNext: "Done next",
	duplicate: "Duplicate",
	move: "Move",
	note: "Note",
	edit: "Edit",
	nothing: "Nothing",
};

const HELP: Record<SecondPressFunction, string> = {
	deselect: "Ends the selection.",
	cycleLevel: "Goes to the target's next level, or marks a planned one as done.",
	doneAll: "Marks all lines and the level as done.",
	doneNext: "Ticks the first line that isn't done.",
	duplicate: "Copies the entry to a day that you pick.",
	move: "Moves the entry to another day that you pick.",
	note: "Opens the entry's note in the quick bar.",
	edit: "Opens the entry.",
	nothing: "Does nothing.",
};

interface PressSelectProps<T extends SecondPressFunction> {
	label: string;
	options: readonly T[];
	value: T;
	onChange: (value: T) => void;
}

function PressSelect<T extends SecondPressFunction>({
	label,
	options,
	value,
	onChange,
}: PressSelectProps<T>) {
	const id = useId();
	const helpId = useId();
	return (
		<div className="press-settings__item">
			<label htmlFor={id}>{label}</label>
			<select
				id={id}
				value={value}
				aria-describedby={helpId}
				onChange={(e) => {
					const chosen = options.find((option) => option === e.target.value);
					if (chosen) onChange(chosen);
				}}
			>
				{options.map((option) => (
					<option key={option} value={option}>
						{NAMES[option]}
					</option>
				))}
			</select>
			<p id={helpId}>{HELP[value]}</p>
		</div>
	);
}

/** What three presses on a tracker cell do (A-21, T-19). */
export const PressSettings = () => {
	const { secondPress, longPress, longPressSelected } = useAppearance();
	return (
		<section className="settings__section press-settings" aria-labelledby="settings-presses">
			<h3 id="settings-presses">Tracker presses</h3>
			<PressSelect
				label="Press on the selected cell"
				options={SECOND_PRESS_FUNCTIONS}
				value={secondPress}
				onChange={(secondPress) => saveAppearance({ secondPress })}
			/>
			<PressSelect
				label="Long press on another cell"
				options={PRESS_FUNCTIONS}
				value={longPress}
				onChange={(longPress) => saveAppearance({ longPress })}
			/>
			<PressSelect
				label="Long press on the selected cell"
				options={PRESS_FUNCTIONS}
				value={longPressSelected}
				onChange={(longPressSelected) => saveAppearance({ longPressSelected })}
			/>
			<p>On a keyboard, Shift+Enter is a long press.</p>
		</section>
	);
};
