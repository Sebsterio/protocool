import type { Ref } from "react";

import "./level-button.scss";

interface LevelButtonProps {
	label: string;
	intensity?: number;
	recovery?: number;
	expanded?: boolean;
	ref?: Ref<HTMLButtonElement>;
	/** Whether this is the entry's level, and its state: half-selected for planned, fully for done (M-11). */
	state: "planned" | "done" | null;
	onTap: () => void;
}

const recoveryText = (recovery: number) =>
	recovery > 1 ? `${recovery} days` : recovery === 1 ? "1 day" : "none";

// aria-pressed: "mixed" for a planned level, "true" for a done one, and the state is part of the name (M-16)
export const LevelButton = ({
	label,
	intensity,
	recovery,
	state,
	expanded,
	ref,
	onTap,
}: LevelButtonProps) => {
	let classes = `level-button level-button--level-${Math.min(intensity ?? 1, 3)}`;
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
				<span className="level-button__note">Recovery: {recoveryText(recovery)}</span>
			)}
			{state && <span className="sr-only"> ({state})</span>}
		</button>
	);
};
