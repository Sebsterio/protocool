import { isUnrated } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";
import { useId } from "react";

import { Button } from "@/components";

import { MAX_INTENSITY, MAX_RECOVERY, doneOn, levelState } from "../entry-modal.utils";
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
	/** The entry's level snapshot, in the state that it shows (M-32); null for none. */
	level: EntryLevel | null;
	/** Whether the target still has the snapshot's level (M-21); a custom level has none. */
	known: boolean;
	/** A long press can plan a level: not while all of the entry's lines are logs (M-32). */
	canPlan: boolean;
	custom: CustomInputs;
	setCustom: (custom: CustomInputs) => void;
	/** Sets a level from its button, the planned one marked done, or none (M-14), saves and closes (M-12, M-23). */
	onTap: (level: EntryLevel | null) => void;
	/** Custom's button: shows the inputs, or saves them, as planned after a long press, and brings the levels back (M-15). */
	onCustom: (isPlanned: boolean) => void;
	/** In the quick bar: the inputs show alone, between the caller's buttons, and no note shows (Q-8). */
	isInBar?: boolean;
}

// The level (M-10 to M-16): one row with Custom, then None and the target's levels, or Custom's inputs. The last two stay mounted, so
// that they can slide. A press sets a level as done, and a long press as planned; on a future day both plan it (M-12).
export const LevelsSection = ({
	target,
	day,
	level,
	known,
	canPlan,
	custom,
	setCustom,
	onTap,
	onCustom,
	isInBar,
}: LevelsSectionProps) => {
	// Only the snapshot's level id marks a level's button (M-21): a level without a button shows on Custom (M-11)
	const stateOf = (id: string) => (level?.levelId === id ? levelState(level) : null);

	// Level 0 shows on None (M-11)
	const isNone = !level || (level.done && isUnrated(level));
	const customState = known || isNone ? null : levelState(level);
	// Without Custom's button, the group says what the button would: the level's state (M-16)
	const hiddenState = isInBar && custom.open && customState;

	const noteId = useId();
	const hasNote = day !== "future";
	const describedBy = hasNote && canPlan ? noteId : undefined;

	return (
		<div
			className="entry-level"
			role="group"
			aria-label={hiddenState ? `Level (${hiddenState})` : "Level"}
		>
			<div className="entry-level__row">
				{!(isInBar && custom.open) && (
					<LevelButton
						label="Custom"
						expanded={custom.open}
						state={customState}
						describedBy={custom.open ? describedBy : undefined}
						onTap={() => onCustom(false)}
						onLongPress={custom.open ? () => onCustom(true) : undefined}
					/>
				)}
				<div className="entry-level__panels">
					<div className="entry-level__panel" inert={custom.open} aria-hidden={custom.open}>
						<LevelButton
							label="None"
							isNone
							state={isNone ? "done" : null}
							onTap={() => onTap(null)}
						/>
						{target.levels.map(({ id, label, intensity, recovery }) => {
							const set = (done: boolean) => onTap({ levelId: id, intensity, recovery, done });
							return (
								<LevelButton
									key={id}
									label={label}
									recovery={recovery}
									state={stateOf(id)}
									describedBy={describedBy}
									onTap={() => set(doneOn(day))}
									onLongPress={() => set(false)}
								/>
							);
						})}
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
						{!isInBar && level && !known && !level.done && day !== "future" && (
							<Button text="Mark done" handler={() => onTap({ ...level, done: true })} />
						)}
					</div>
				</div>
			</div>

			{/* In the quick bar only as the buttons' description (M-13, M-16). It keeps its place while it doesn't apply, so that
			    nothing moves under the finger that ticks the last line */}
			{hasNote && (
				<p
					id={noteId}
					className="entry-level__note"
					hidden={isInBar}
					style={{ visibility: canPlan ? undefined : "hidden" }}
				>
					Long press a level to plan it<span className="sr-only">, or press Shift+Enter</span>.
				</p>
			)}
		</div>
	);
};

export default LevelsSection;
