import type { Target } from "@/data/protocol-targets";
import type { EntryData, EntryLevel, Line } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, MouseEvent, ReactNode } from "react";

import { Button, Fieldset } from "@/components";
import { LevelsSection, LineInputs } from "@/containers/entry-modal/components";
import { MAX_LINES, doneOn, lineOf, newRow } from "@/containers/entry-modal/entry-modal.utils";
import type { Day } from "@/containers/entry-modal/entry-modal.utils";
import { useLevelDraft } from "@/containers/entry-modal/use-level-draft";
import { scrollDistance } from "@/utils/tracker-cell";

import { hasPlans } from "../../press-functions";
import { DOUBLE_PRESS_MS } from "../../tracker.utils";
import type { QuickView } from "../../use-selection";

import { useKeyboardOffset } from "./use-keyboard-offset";

import "./quick-bar.scss";

const ICONS = {
	clear: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM8 9h8v10H8V9zm7.5-5l-1-1h-5l-1 1H5v2h14V4z",
	move: "M10 9h4V6h3l-5-5-5 5h3v3zm-1 1H6V7l-5 5 5 5v-3h3v-4zm14 2l-5-5v3h-3v4h3v3l5-5zm-9 3h-4v3H7l5 5 5-5h-3v-3z",
	duplicate:
		"M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z",
	edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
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

/** What the new line will be (Q-9). */
const INPUT_LABELS: Record<Day, string> = { past: "Log", today: "Log/Plan", future: "Plan" };

interface ActionProps {
	icon: keyof typeof ICONS;
	label: string;
	isDisabled?: boolean;
	/** The view that the action opens, which gives the focus back to it. */
	opens?: QuickView;
	onPress: () => void;
}

// On a narrow screen the row scrolls, and the browser leaves an action that is only partly in view where it is. Not for a
// press, whose release must still find the action
const revealAction = (e: FocusEvent<HTMLButtonElement>) => {
	const action = e.currentTarget;
	const row = action.parentElement;
	if (!row || !action.matches(":focus-visible")) return;
	const [box, view] = [action.getBoundingClientRect(), row.getBoundingClientRect()];
	row.scrollLeft += scrollDistance(box.left, box.right, view.left, view.right);
};

const Action = ({ icon, label, isDisabled, opens, onPress }: ActionProps) => (
	<button
		type="button"
		className="quick-bar__action"
		// Not `disabled`: Done has nothing left to do after its press, and would lose the focus
		aria-disabled={isDisabled || undefined}
		data-opens={opens}
		onFocus={revealAction}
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
	/** The entry isn't known yet. The actions don't show it, or they would blink as the selection moves. */
	isLoading: boolean;
	entry: EntryData | undefined;
	view: QuickView;
	setView: (view: QuickView) => void;
	/** The view of the entry's note (Q-13). */
	noteBox: ReactNode;
	/** Gives the cell the focus, for a view that no action here opened. */
	focusCell: () => void;
	/** A write is under way: the bar is blocked until it has committed or failed. */
	isPending: boolean;
	/** Removes the entry (Q-12). */
	clear: () => void;
	/** Each starts the pick of a destination (D-7, D-8). */
	move: () => void;
	duplicate: () => void;
	/** Opens the Entry modal on the cell. */
	edit: () => void;
	setDone: () => void;
	setLevel: (level: EntryLevel | null) => void;
	addLine: (line: Line) => void;
}

/** The quick actions for the selected cell (Q-6 to Q-13). */
const QuickBar = ({
	day,
	target,
	cellName,
	isLoading,
	entry,
	view,
	setView,
	noteBox,
	focusCell,
	isPending,
	clear,
	move,
	duplicate,
	edit,
	setDone,
	setLevel,
	addLine,
}: QuickBarProps) => {
	const keyboardOffset = useKeyboardOffset();
	const goBack = () => setView("actions");
	// These views start from what is stored
	const isViewLoading = (view === "level" || view === "note") && isLoading;

	// Another view replaces the control that was pressed. The focus goes to the first one of the new view, and back to the
	// action that opened it. Not before a write has ended, because the controls are blocked until then
	const root = useRef<HTMLElement>(null);
	const lastView = useRef<QuickView>("actions");
	const lastCell = useRef(cellName);
	const toFocus = useRef<string | null>(null);
	useLayoutEffect(() => {
		if (lastCell.current !== cellName) {
			// Another cell is selected: the focus is there
			lastCell.current = cellName;
			lastView.current = view;
			toFocus.current = null;
		}
		if (isPending) return;
		if (lastView.current !== view) {
			toFocus.current = view === "actions" ? `[data-opens=${lastView.current}]` : "button";
			lastView.current = view;
		}
		if (!toFocus.current || isViewLoading) return;
		const active = document.activeElement;
		// Escape can also come from the cell, which keeps the focus, and the note box takes it itself
		if (view !== "note" && (active === document.body || root.current?.contains(active))) {
			const control = root.current?.querySelector<HTMLElement>(toFocus.current);
			if (control) control.focus({ preventScroll: true });
			else focusCell();
		}
		toFocus.current = null;
	}, [view, cellName, isPending, isViewLoading, focusCell]);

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
				<div
					className={`quick-bar__content ${view === "actions" ? "quick-bar__content--actions" : ""}`}
					onClickCapture={dropDoublePress}
				>
					{view === "actions" && (
						<>
							<Action icon="clear" label="Clear" isDisabled={!entry} onPress={clear} />
							<Action icon="move" label="Move" isDisabled={!entry} onPress={move} />
							<Action icon="duplicate" label="Duplicate" isDisabled={!entry} onPress={duplicate} />
							<Action icon="edit" label="Edit" onPress={edit} />
							<Action
								icon="done"
								label="Done"
								isDisabled={day === "future" || !hasPlans(entry)}
								onPress={setDone}
							/>
							<Action icon="level" label="Level" opens="level" onPress={() => setView("level")} />
							<Action
								icon="input"
								label={INPUT_LABELS[day]}
								isDisabled={!target.metrics.length || (entry?.details.length ?? 0) >= MAX_LINES}
								opens="input"
								onPress={() => setView("input")}
							/>
						</>
					)}
					{view === "level" && !isLoading && (
						<LevelView
							// Opened anew when the level changes elsewhere: its inputs start from the stored one
							key={JSON.stringify(entry?.level ?? null)}
							target={target}
							day={day}
							level={entry?.level ?? null}
							setLevel={setLevel}
							onBack={goBack}
						/>
					)}
					{view === "note" && !isLoading && noteBox}
					{view === "input" && (
						<InputView target={target} day={day} addLine={addLine} onBack={goBack} />
					)}
				</div>
			</Fieldset>
		</section>
	);
};

export default QuickBar;
