import { LevelButton } from ".";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@workout-optimizer/shared";
import { useRef } from "react";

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
	/** Sets a level from its button, the planned one marked done, or none (M-14), saves and closes (M-12, M-23). */
	onTap: (level: EntryLevel | null) => void;
	/** Custom's button: shows the inputs, or saves them and closes; unchanged ones only go away (M-15). */
	onCustom: () => void;
	/** Drops what was typed in the inputs and brings the levels back (M-15). */
	onDiscard: () => void;
	/** The state a level set now takes (M-12, M-15). */
	done: boolean;
}

// The level (M-10 to M-16): one row with Custom, then the target's levels or Custom's inputs. Both stay mounted, so that
// they can slide. On today's cells, the Planning / Logging switch decides whether a level set now is planned or done.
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
	onDiscard,
	done,
}: LevelsSectionProps) => {
	const customButton = useRef<HTMLButtonElement>(null);
	// Only the snapshot's level id marks a level's button (M-21): a level without a button shows on Custom (M-11)
	const stateOf = (id: string) => (level?.levelId === id ? levelState(level) : null);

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

			<div className="entry-level__row">
				<LevelButton
					ref={customButton}
					label="Custom"
					expanded={custom.open}
					state={known ? null : levelState(level)}
					onTap={onCustom}
				/>
				<div className="entry-level__panels">
					<div className="entry-level__panel" inert={custom.open} aria-hidden={custom.open}>
						{target.levels.map((lvl) => (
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

						{level && (
							<Button
								text="×"
								aria-label="Clear level"
								handler={(event) => {
									// M-15: the second click on Discard can land here.
									if (event.detail <= 1) onTap(null);
								}}
							/>
						)}
					</div>
					<div
						className="entry-level__panel entry-level__panel--inputs"
						inert={!custom.open}
						aria-hidden={!custom.open}
					>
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
						{level && !known && !level.done && day !== "future" && (
							<Button text="Mark done" handler={() => onTap({ ...level, done: true })} />
						)}
						<Button
							text="×"
							aria-label="Discard custom level"
							handler={() => {
								customButton.current?.focus();
								onDiscard();
							}}
						/>
					</div>
				</div>
			</div>
		</div>
	);
};

export default LevelsSection;
