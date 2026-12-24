import type { Target } from "@/data/protocol-targets";
import type { EntryData, EntryLevel, Line } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";

import { Button, Fieldset } from "@/components";
import { LevelsSection, LineInputs } from "@/containers/entry-modal/components";
import { MAX_LINES, doneOn, lineOf, newRow } from "@/containers/entry-modal/entry-modal.utils";
import type { Day } from "@/containers/entry-modal/entry-modal.utils";
import { useLevelDraft } from "@/containers/entry-modal/use-level-draft";

import { DOUBLE_PRESS_MS } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";

import { hasPlans } from "./quick-bar.utils";
import { useKeyboardOffset } from "./use-keyboard-offset";

import "./quick-bar.scss";

const ICONS = {
	done: "M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z",
	level: "M4.5 14h4v6h-4zM10 9h4v11h-4zM15.5 4h4v16h-4z",
	input: "M14 10H2v2h12v-2zm0-4H2v2h12V6zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zM2 16h8v-2H2v2z",
	back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
};

const BarIcon = ({ name }: { name: keyof typeof ICONS }) => (
	<svg className="quick-bar__icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d={ICONS[name]} />
	</svg>
);

interface ActionProps {
	icon: keyof typeof ICONS;
	label: string;
	isDisabled: boolean;
	onPress: () => void;
}

const Action = ({ icon, label, isDisabled, onPress }: ActionProps) => (
	<button
		type="button"
		className="quick-bar__action"
		// Not `disabled`: Done has nothing left to do after its press, and would lose the focus
		aria-disabled={isDisabled || undefined}
		onClick={isDisabled ? undefined : onPress}
	>
		<BarIcon name={icon} />
		{label}
	</button>
);

interface LevelViewProps {
	target: Target;
	day: Day;
	level: EntryLevel | null;
	setLevel: (level: EntryLevel | null) => void;
	onBack: () => void;
}

// The modal's level row without its switch (Q-8)
const LevelView = ({ target, day, level, setLevel, onBack }: LevelViewProps) => {
	const done = doneOn(day, true);
	const { known, custom, setCustom, customLevel, pressCustom, discardCustom } = useLevelDraft(
		target,
		level,
		done
	);
	return (
		<>
			<Button compact aria-label="Back" handler={onBack}>
				<BarIcon name="back" />
			</Button>
			<LevelsSection
				{...{ target, day, level, known, custom, setCustom, done }}
				onTap={setLevel}
				onCustom={() =>
					pressCustom(() => {
						const next = customLevel();
						if (next) setLevel(next);
						else onBack(); // both inputs were emptied
					})
				}
				onDiscard={discardCustom}
			/>
		</>
	);
};

interface InputViewProps {
	target: Target;
	day: Day;
	addLine: (line: Line) => void;
	onBack: () => void;
}

// One new line, as in the modal's Details (Q-9). Today it starts as a plan
const InputView = ({ target, day, addLine, onBack }: InputViewProps) => {
	const [row, setRow] = useState(() => newRow(target, day === "past"));
	return (
		<form
			className="quick-bar__form"
			noValidate // the inputs are cut to their limits (M-4)
			onSubmit={(e) => {
				e.preventDefault();
				addLine(lineOf(target, row));
			}}
		>
			<button
				type="button"
				className="button button--compact"
				aria-label="Discard line"
				onClick={onBack}
			>
				×
			</button>
			<div className={`entry-lines__line entry-lines__line--${row.done ? "log" : "plan"}`}>
				<LineInputs target={target} day={day} row={row} onChange={setRow} />
			</div>
			<button type="submit" className="button button--primary quick-bar__ok">
				OK
			</button>
		</form>
	);
};

interface QuickBarProps {
	day: Day;
	target: Target;
	cellName: string;
	/** The cell's entry isn't known yet. */
	isLoading: boolean;
	entry: EntryData | undefined;
	view: QuickView;
	setView: (view: QuickView) => void;
	/** A write is under way: the bar is blocked until it has committed or failed. */
	isPending: boolean;
	setDone: () => void;
	setLevel: (level: EntryLevel | null) => void;
	addLine: (line: Line) => void;
}

/** The quick actions for the selected cell (Q-6 to Q-11). */
const QuickBar = ({
	day,
	target,
	cellName,
	isLoading,
	entry,
	view,
	setView,
	isPending,
	setDone,
	setLevel,
	addLine,
}: QuickBarProps) => {
	const keyboardOffset = useKeyboardOffset();
	const goBack = () => setView("actions");

	// Another view replaces the control that was pressed. The focus goes to the first one of the new view, and back to the
	// action that opened it. Not before a write has ended, because the controls are blocked until then
	const root = useRef<HTMLElement>(null);
	const lastView = useRef(view);
	useLayoutEffect(() => {
		if (isPending || lastView.current === view) return;
		const index = view === "actions" ? ["actions", "level", "input"].indexOf(lastView.current) : 0;
		lastView.current = view;
		const active = document.activeElement;
		// Escape can also come from the cell, which keeps the focus
		if (active === document.body || root.current?.contains(active))
			root.current?.querySelectorAll("button")[index]?.focus({ preventScroll: true });
	}, [view, isPending]);

	// The second tap of a double tap would press whatever comes in under the finger: a level, OK or Done. The keyboard's
	// clicks have no `detail`
	const lastSeen = useRef(view);
	const changedAt = useRef(-Infinity);
	useLayoutEffect(() => {
		if (lastSeen.current === view) return;
		lastSeen.current = view;
		changedAt.current = performance.now();
	}, [view]);
	const dropDoublePress = (e: MouseEvent) => {
		if (!e.detail || performance.now() - changedAt.current >= DOUBLE_PRESS_MS) return;
		e.preventDefault(); // OK would submit
		e.stopPropagation();
	};

	const style: CSSProperties & Record<`--${string}`, string> = {
		"--keyboard-offset": `${keyboardOffset}px`,
	};
	return (
		<section
			ref={root}
			className="quick-bar"
			style={style}
			aria-label={`Quick actions: ${cellName}`}
			tabIndex={-1} // a click between the buttons keeps the focus here
		>
			<Fieldset disabled={isPending}>
				<div className="quick-bar__content" onClickCapture={dropDoublePress}>
					{view === "actions" && (
						<>
							<Action
								icon="done"
								label="Done"
								isDisabled={isLoading || day === "future" || !hasPlans(entry)}
								onPress={setDone}
							/>
							<Action
								icon="level"
								label="Level"
								isDisabled={isLoading}
								onPress={() => setView("level")}
							/>
							<Action
								icon="input"
								label="Input"
								isDisabled={
									isLoading || !target.metrics.length || (entry?.details.length ?? 0) >= MAX_LINES
								}
								onPress={() => setView("input")}
							/>
						</>
					)}
					{view === "level" && (
						<LevelView
							// Opened anew when the level changes elsewhere: its inputs start from the stored one
							key={JSON.stringify(entry?.level)}
							target={target}
							day={day}
							level={entry?.level ?? null}
							setLevel={setLevel}
							onBack={goBack}
						/>
					)}
					{view === "input" && (
						<InputView target={target} day={day} addLine={addLine} onBack={goBack} />
					)}
				</div>
			</Fieldset>
		</section>
	);
};

export default QuickBar;
