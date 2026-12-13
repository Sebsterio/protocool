import { LevelButton } from ".";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@workout-optimizer/shared";

import { Button, Input } from "@/components";

import { MAX_INTENSITY, MAX_RECOVERY, levelState, toNumber } from "../entry-modal.utils";
import type { Day } from "../entry-modal.utils";

import "./levels-section.scss";

/** The Custom inputs (M-15): whether they show, and their values (undefined: an empty box). */
export interface CustomInputs {
	open: boolean;
	intensity: number | undefined;
	recovery: number | undefined;
}

interface LevelsSectionProps {
	target: Target;
	day: Day;
	/** The entry's level snapshot as stored; null for none. */
	level: EntryLevel | null;
	/** Whether the target still has the snapshot's level (M-21); a custom level has none. */
	known: boolean;
	logging: boolean;
	setLogging: (logging: boolean) => void;
	custom: CustomInputs;
	setCustom: (custom: CustomInputs) => void;
	/** Sets a level from its button, or the planned one marked done, saves and closes (M-12, M-23). */
	onTap: (level: EntryLevel) => void;
	/** The state a level set now takes (M-12, M-15). */
	done: boolean;
}

// The level (M-10 to M-16): the target's levels, each with its label and recovery, then Custom. On today's cells, the
// Planning / Logging switch decides whether a level set now is planned or done.
export const LevelsSection = ({
	target,
	day,
	level,
	known,
	logging,
	setLogging,
	custom,
	setCustom,
	onTap,
	done,
}: LevelsSectionProps) => {
	// Only the snapshot's level id marks a button (M-21): a custom level, or one the target lost, marks none
	const stateOf = (id: string) => (level?.levelId === id ? levelState(level) : null);
	const state = levelState(level);

	return (
		<div className="entry-level" role="group" aria-label="Level">
			{day === "today" && (
				<div className="entry-level__switch">
					<span aria-hidden="true">Planning</span>
					<button
						type="button"
						role="switch"
						className="entry-level__toggle"
						aria-label="Logging"
						aria-checked={logging}
						onClick={() => setLogging(!logging)}
					>
						<span className="entry-level__thumb" />
					</button>
					<span aria-hidden="true">Logging</span>
				</div>
			)}

			<div className="entry-level__buttons">
				{!custom.open &&
					target.levels.map((lvl) => (
						<LevelButton
							key={lvl.id}
							label={lvl.label}
							intensity={lvl.intensity}
							recovery={lvl.recovery}
							state={stateOf(lvl.id)}
							onTap={() =>
								onTap({ levelId: lvl.id, intensity: lvl.intensity, recovery: lvl.recovery, done })
							}
						/>
					))}
				<button
					type="button"
					className="button entry-level__custom"
					aria-expanded={custom.open}
					onClick={() => setCustom({ ...custom, open: !custom.open })}
				>
					Custom
				</button>
			</div>

			{custom.open && (
				<div className="entry-level__inputs">
					<Input
						type="number"
						label="Intensity"
						column
						narrow
						min={0}
						max={MAX_INTENSITY}
						value={custom.intensity ?? ""}
						handler={(text) => setCustom({ ...custom, intensity: toNumber(text, MAX_INTENSITY) })}
					/>
					<Input
						type="number"
						label="Recovery"
						column
						narrow
						min={0}
						max={MAX_RECOVERY}
						value={custom.recovery ?? ""}
						handler={(text) => setCustom({ ...custom, recovery: toNumber(text, MAX_RECOVERY) })}
					/>
				</div>
			)}

			{/* No button marks a custom level, or one the target no longer has: its state shows here (M-11, M-16),
			    with the only way to log it as it was planned (M-23) */}
			{level && !known && (
				<div className="entry-level__status">
					<p className="entry-level__state">Custom level, {state}</p>
					{!level.done && day !== "future" && (
						<Button text="Mark done" handler={() => onTap({ ...level, done: true })} />
					)}
				</div>
			)}
		</div>
	);
};

export default LevelsSection;
