import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";
import { useRef } from "react";

import { Button, Input } from "@/components";

import { MAX_INTENSITY, MAX_RECOVERY, levelState, toNumber } from "../entry-modal.utils";
import type { Day } from "../entry-modal.utils";

import { GUARD_MS } from "./changed-warning";
import { LevelButton } from "./level-button";
import { NumberSteps, stepValue } from "./number-steps";
import { useNumberSteps } from "./use-number-steps";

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
	/** Custom's button: shows the inputs, or saves them and closes; unchanged ones only go away (M-15). */
	onCustom: () => void;
	/** Drops what was typed in the inputs and brings the levels back (M-15). */
	onDiscard: () => void;
	/** The state a level set now takes (M-12, M-15). */
	done: boolean;
}

// The level (M-10 to M-16): one row with "×", Custom, then the target's levels or Custom's inputs. The last two stay mounted, so that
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
	// The second tap of a double tap on Discard would save whatever comes in under the finger: a level, or Clear level
	const discardedAt = useRef(-Infinity);
	const isAfterDiscard = () => performance.now() - discardedAt.current < GUARD_MS;
	// Only the snapshot's level id marks a level's button (M-21): a level without a button shows on Custom (M-11)
	const stateOf = (id: string) => (level?.levelId === id ? levelState(level) : null);

	const steps = useNumberSteps();
	const setInput = (id: string, value: number | undefined) => setCustom({ ...custom, [id]: value });
	const stepped = CUSTOM_BOXES.find(({ id }) => custom.open && id === steps.activeId);

	return (
		<div className="entry-level" role="group" aria-label="Level" {...steps.group}>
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
				{/* One place for both, so that the row doesn't move (M-14, M-15) */}
				{custom.open ? (
					<Button
						key="discard"
						compact
						text="×"
						aria-label="Discard custom level"
						handler={() => {
							discardedAt.current = performance.now();
							customButton.current?.focus();
							onDiscard();
						}}
					/>
				) : (
					<Button
						key="clear"
						compact
						text="×"
						aria-label="Clear level"
						disabled={!level}
						handler={() => {
							if (!isAfterDiscard()) onTap(null);
						}}
					/>
				)}
				<LevelButton
					ref={customButton}
					label="Custom"
					expanded={custom.open}
					state={known ? null : levelState(level)}
					onTap={onCustom}
				/>
				<div className="entry-level__panels">
					<div
						className="entry-level__panel"
						inert={custom.open}
						aria-hidden={custom.open}
						onClickCapture={(e) => {
							if (isAfterDiscard()) e.stopPropagation();
						}}
					>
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
							<Input
								key={id}
								type="number"
								label={label}
								column
								narrow
								min={0}
								max={max}
								value={custom[id] ?? ""}
								handler={(text) => setInput(id, toNumber(text))}
								{...steps.box(id)}
							/>
						))}
						{level && !known && !level.done && day !== "future" && (
							<Button text="Mark done" handler={() => onTap({ ...level, done: true })} />
						)}
					</div>
				</div>
			</div>
			{stepped && (
				<NumberSteps
					key={stepped.id}
					label={stepped.label}
					value={custom[stepped.id]}
					max={stepped.max}
					onStep={(step) => setInput(stepped.id, stepValue(custom[stepped.id], step, stepped.max))}
				/>
			)}
		</div>
	);
};

export default LevelsSection;
