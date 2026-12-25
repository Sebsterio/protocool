import type { Ref } from "react";

import "./level-button.scss";

interface LevelButtonProps {
	label: string;
	recovery?: number;
	expanded?: boolean;
	/** The choice of no level, which is neither planned nor done. */
	isNone?: boolean;
	ref?: Ref<HTMLButtonElement>;
	/** Whether this is the entry's level, and its state: half-selected for planned, fully for done (M-11). */
	state: "planned" | "done" | null;
	onTap: () => void;
}

// aria-pressed: "mixed" for a planned level, "true" for a done one, and the state is part of the name (M-16)
export const LevelButton = ({
	label,
	recovery,
	state,
	expanded,
	isNone,
	ref,
	onTap,
}: LevelButtonProps) => {
	let classes = "level-button";
	if (state) classes += ` level-button--${state}`;

	return (
		<button
			ref={ref}
			aria-expanded={expanded}
			type="button"
			className={classes}
			aria-pressed={state === "done" ? "true" : state === "planned" ? "mixed" : "false"}
			onClick={onTap}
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
