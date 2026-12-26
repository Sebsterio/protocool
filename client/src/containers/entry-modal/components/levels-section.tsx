import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";

import { Button } from "@/components";

import { MAX_INTENSITY, MAX_RECOVERY, levelState } from "../entry-modal.utils";
import type { Day } from "../entry-modal.utils";

import { LevelButton } from "./level-button";
import { NumberWithArrows } from "./number-with-arrows";

import "./levels-section.scss";

/** The Custom inputs (M-15): whether they show, and their values (undefined: an empty box). */
export interface CustomInputs {
	open: boolean;
	intensity: number | undefined;
	recovery: number | undefined;
}

const CUSTOM_BOXES = [
	{ id: "intensity", label: "Intensity", max: MAX_INTENSITY },
	{ id: "recovery", label: "Recovery", max: MAX_RECOVERY },
] as const;

interface LevelsSectionProps {
	target: Target;
	day: Day;
	/** The entry's level snapshot as stored; null for none. */
	level: EntryLevel | null;
	/** Whether the target still has the snapshot's level (M-21); a custom level has none. */
	known: boolean;
	/** The Planning / Logging switch, which the quick bar doesn't have (Q-8). */
	logging?: boolean;
	setLogging?: (logging: boolean) => void;
	custom: CustomInputs;
	setCustom: (custom: CustomInputs) => void;
	/** Sets a level from its button, the planned one marked done, or none (M-14), saves and closes (M-12, M-23). */
	onTap: (level: EntryLevel | null) => void;
	/** Custom's button: shows the inputs, or saves them and brings the levels back (M-15). */
	onCustom: () => void;
	/** The inputs show alone, between buttons that the caller has beside them (Q-8). */
	hasInputsAlone?: boolean;
	/** The state a level set now takes (M-12, M-15). */
	done: boolean;
}

// The level (M-10 to M-16): one row with Custom, then None and the target's levels, or Custom's inputs. The last two stay mounted, so
// that they can slide. On today's cells, the Planning / Logging switch decides whether a level set now is planned or done.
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
	onCustom,
	hasInputsAlone,
	done,
}: LevelsSectionProps) => {
	// Only the snapshot's level id marks a level's button (M-21): a level without a button shows on Custom (M-11)
	const stateOf = (id: string) => (level?.levelId === id ? levelState(level) : null);

	// Without Custom's button, the group says what the button would: the level's state (M-16)
	const hiddenState = hasInputsAlone && custom.open && !known && levelState(level);

	return (
		<div
			className="entry-level"
			role="group"
			aria-label={hiddenState ? `Level (${hiddenState})` : "Level"}
		>
			{day === "today" && setLogging && (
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

			<div className="entry-level__row">
				{!(hasInputsAlone && custom.open) && (
					<LevelButton
						label="Custom"
						expanded={custom.open}
						state={known ? null : levelState(level)}
						onTap={onCustom}
					/>
				)}
				<div className="entry-level__panels">
					<div className="entry-level__panel" inert={custom.open} aria-hidden={custom.open}>
						<LevelButton
							label="None"
							isNone
							state={level ? null : "done"}
							onTap={() => onTap(null)}
						/>
						{target.levels.map((lvl) => (
							<LevelButton
								key={lvl.id}
								label={lvl.label}
								recovery={lvl.recovery}
								state={stateOf(lvl.id)}
								onTap={() =>
									onTap({ levelId: lvl.id, intensity: lvl.intensity, recovery: lvl.recovery, done })
								}
							/>
						))}
					</div>
					<div
						className="entry-level__panel entry-level__panel--inputs"
						inert={!custom.open}
						aria-hidden={!custom.open}
					>
						{CUSTOM_BOXES.map(({ id, label, max }) => (
							<NumberWithArrows
								key={id}
								label={label}
								max={max}
								value={custom[id]}
								setValue={(value) => setCustom({ ...custom, [id]: value })}
							/>
						))}
						{!hasInputsAlone && level && !known && !level.done && day !== "future" && (
							<Button text="Mark done" handler={() => onTap({ ...level, done: true })} />
						)}
					</div>
				</div>
			</div>
		</div>
	);
};

export default LevelsSection;
