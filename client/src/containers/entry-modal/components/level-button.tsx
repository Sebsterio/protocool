import { useLongPress } from "@/utils/use-long-press";

import "./level-button.scss";

interface LevelButtonProps {
	label: string;
	recovery?: number;
	expanded?: boolean;
	/** The choice of no level, which is neither planned nor done. */
	isNone?: boolean;
	/** Whether this is the entry's level, and its state: a dashed line for planned, filled for done (M-11). */
	state: "planned" | "done" | null;
	/** The id of the note on what a long press does (M-16). */
	describedBy?: string;
	onTap: () => void;
	onLongPress?: () => void;
}

// aria-pressed: "mixed" for a planned level, "true" for a done one, and the state is part of the name (M-16)
export const LevelButton = ({
	label,
	recovery,
	state,
	expanded,
	isNone,
	describedBy,
	onTap,
	onLongPress,
}: LevelButtonProps) => {
	const pressHandlers = useLongPress(onTap, onLongPress);
	let classes = "level-button";
	if (state) classes += ` level-button--${state}`;

	return (
		<button
			aria-expanded={expanded}
			type="button"
			className={classes}
			aria-pressed={state === "done" ? "true" : state === "planned" ? "mixed" : "false"}
			aria-describedby={describedBy}
			{...pressHandlers}
		>
			<span className="level-button__label">{label}</span>{" "}
			{recovery !== undefined && (
				<span className="level-button__note">
					{/* Only assistive technology gets the word, so that the buttons fit a phone */}
					<span className="sr-only">Recovery: </span>
					{recovery === 1 ? "1 day" : `${recovery} days`}
				</span>
			)}
			{state && !isNone && <span className="sr-only"> ({state})</span>}
		</button>
	);
};
