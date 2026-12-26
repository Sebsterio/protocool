import { effectiveLevel, hasOnlyLogs, partsOf } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData, EntryLevel, Line } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, MouseEvent, ReactNode } from "react";
import { flushSync } from "react-dom";

import { Button, Fieldset, Glyph } from "@/components";
import type { GlyphName } from "@/components";
import {
	LevelsSection,
	LineInputs,
	LineSteps,
	useNumberSteps,
} from "@/containers/entry-modal/components";
import { MAX_LINES, lineOf, newRow } from "@/containers/entry-modal/entry-modal.utils";
import type { Day } from "@/containers/entry-modal/entry-modal.utils";
import { useLevelDraft } from "@/containers/entry-modal/use-level-draft";
import { moveOnEnter } from "@/utils/focus";
import { isKeyboardOpen } from "@/utils/on-screen-keyboard";
import { scrollDistance } from "@/utils/tracker-cell";
import { useLongPress } from "@/utils/use-long-press";

import { canMarkDone } from "../../press-functions";
import { DOUBLE_PRESS_MS } from "../../tracker.utils";
import { useRevealAboveBar } from "../../use-reveal-selected";
import type { QuickView } from "../../use-selection";
import { cellContent } from "../pill/pill.utils";

import { useKeyboardOffset } from "./use-keyboard-offset";

import "./quick-bar.scss";

/** What the new line will be (Q-9). */
const INPUT_LABELS: Record<Day, string> = { past: "Log", today: "Log/Plan", future: "Plan" };

interface ActionProps {
	icon: GlyphName;
	label: string;
	isDisabled?: boolean;
	/** It stays in sight while the row scrolls (Q-14). */
	isPinned?: boolean;
	/** The view that the action opens, which gives the focus back to it. */
	opens?: QuickView;
	onPress: (e: MouseEvent) => void;
}

// On a narrow screen the row scrolls, and the browser leaves an action that is only partly in view where it is. Not for a
// press, whose release must still find the action
const revealAction = (e: FocusEvent<HTMLButtonElement>) => {
	const action = e.currentTarget;
	const row = action.parentElement;
	if (!row || !action.matches(":focus-visible")) return;
	const [box, view] = [action.getBoundingClientRect(), row.getBoundingClientRect()];
	const pinned = row.querySelector(".quick-bar__action--pinned");
	if (pinned === action) return;
	const end = pinned?.getBoundingClientRect().left ?? view.right;
	row.scrollLeft += scrollDistance(box.left, box.right, view.left, end);
};

/** After a tap that closes the bar, the second tap of a double tap would press or focus what was under it. */
const dropPressesIn = (area: DOMRect) => {
	const drop = (e: globalThis.MouseEvent) => {
		const { clientX: x, clientY: y } = e;
		if (!e.detail || x < area.left || x >= area.right || y < area.top || y >= area.bottom) return;
		e.preventDefault();
		e.stopPropagation();
	};
	const dropping = new AbortController();
	for (const type of ["mousedown", "click"] as const)
		window.addEventListener(type, drop, { capture: true, signal: dropping.signal });
	setTimeout(() => dropping.abort(), DOUBLE_PRESS_MS);
};

/** Matches nothing in the bar. */
const NO_CONTROL = ":not(*)";

const Action = ({ icon, label, isDisabled, isPinned, opens, onPress }: ActionProps) => (
	<button
		type="button"
		className={`quick-bar__action ${isPinned ? "quick-bar__action--pinned" : ""}`}
		// Not `disabled`: Done has nothing left to do after its press, and would lose the focus
		aria-disabled={isDisabled || undefined}
		data-opens={opens}
		onFocus={revealAction}
		onClick={isDisabled ? undefined : onPress}
	>
		<Glyph name={icon} />
		{label}
	</button>
);

interface LevelViewProps {
	target: Target;
	day: Day;
	entry: EntryData | undefined;
	setLevel: (level: EntryLevel | null) => void;
	onBack: () => void;
	/** Other controls have come in under the finger. */
	onSwap: () => void;
}

// The modal's level row without its note. Custom's inputs replace the whole row, between Back and a tick (Q-8)
const LevelView = ({ target, day, entry, setLevel, onBack, onSwap }: LevelViewProps) => {
	const { details, level } = partsOf(entry);
	const shownLevel = effectiveLevel({ details, level });
	const { known, custom, setCustom, confirmedLevel, plannedLevel, toggleCustom } = useLevelDraft(
		target,
		level,
		day
	);
	// Saving leaves this view. If it fails, the inputs are still there
	const save = (confirmed: EntryLevel | null | undefined) =>
		confirmed === undefined ? onBack() : setLevel(confirmed);
	// A press on the tick sends the form, as Enter in an input does
	const tickHandlers = useLongPress(
		() => {},
		() => save(plannedLevel())
	);
	const form = useRef<HTMLFormElement>(null);
	const swap = () => {
		flushSync(() => toggleCustom());
		onSwap();
		// Custom's button is gone, or back
		const next = custom.open ? "[aria-expanded]" : "button";
		form.current?.querySelector<HTMLElement>(next)?.focus({ preventScroll: true });
	};
	return (
		<form
			ref={form}
			className="quick-bar__form"
			noValidate // the inputs are cut to their limits (M-15)
			onSubmit={(e) => {
				e.preventDefault();
				if (custom.open) save(confirmedLevel(shownLevel));
			}}
		>
			<Button type="button" compact aria-label="Back" handler={custom.open ? swap : onBack}>
				<Glyph name="back" />
			</Button>
			<LevelsSection
				{...{ target, day, known, custom, setCustom }}
				level={shownLevel}
				canPlan={!hasOnlyLogs(details)}
				isInBar
				// None without a level has nothing to store
				onTap={(tapped) => (tapped || level ? setLevel(tapped) : onBack())}
				onCustom={swap}
			/>
			{custom.open && (
				<Button primary compact glyph="check" aria-label="Save level" handlers={tickHandlers} />
			)}
		</form>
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
	const steps = useNumberSteps();
	const save = useRef<HTMLButtonElement>(null);
	return (
		<form
			className="quick-bar__form"
			{...steps.group}
			noValidate // the inputs are cut to their limits (M-4)
			onSubmit={(e) => {
				e.preventDefault();
				addLine(lineOf(target, row));
			}}
		>
			<Button type="button" compact glyph="cross" aria-label="Discard line" handler={onBack} />
			<div
				className={`entry-lines__line entry-lines__line--${row.done ? "log" : "plan"}`}
				// Only with a phone's keyboard: a physical one's Enter saves the line, as in any form
				onKeyDown={(e) => {
					if (isKeyboardOpen()) moveOnEnter(e, save.current);
				}}
			>
				<LineInputs {...{ target, day, row, steps }} onChange={setRow} />
			</div>
			<LineSteps {...{ target, row, steps }} onChange={setRow} />
			<Button ref={save} primary compact glyph="check" aria-label="Save line" />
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
	/** There is room for every action in one row (Q-6). */
	isWide: boolean;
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
	/** Deselects the cell (Q-14). */
	close: () => void;
}

/** The quick actions for the selected cell (Q-6 to Q-14). */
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
	isWide,
	isPending,
	clear,
	move,
	duplicate,
	edit,
	setDone,
	setLevel,
	addLine,
	close,
}: QuickBarProps) => {
	const keyboardOffset = useKeyboardOffset();
	const goBack = () => setView("actions");
	// These views start from what is stored
	const isViewLoading = (view === "level" || view === "note") && isLoading;

	// Another view replaces the control that was pressed. The focus goes to the first one of the new view, and back to the
	// action that opened it. Not before a write has ended, because the controls are blocked until then
	const root = useRef<HTMLElement>(null);
	useRevealAboveBar(root);
	const lastView = useRef<QuickView>("actions");
	const lastCell = useRef(cellName);
	const toFocus = useRef<string | null>(null);
	// A press function can open the note too (T-20). The focus then goes back to the cell
	const openedHere = useRef<QuickView | null>(null);
	const open = (next: QuickView) => {
		openedHere.current = next;
		setView(next);
	};
	useLayoutEffect(() => {
		if (lastCell.current !== cellName) {
			// Another cell is selected: the focus is there
			lastCell.current = cellName;
			lastView.current = view;
			toFocus.current = null;
			openedHere.current = null;
		}
		if (isPending) return;
		if (lastView.current !== view) {
			if (view !== "actions") toFocus.current = "button";
			else {
				toFocus.current =
					openedHere.current === lastView.current ? `[data-opens=${lastView.current}]` : NO_CONTROL;
				openedHere.current = null;
			}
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

	// The second tap of a double tap would press whatever comes in under the finger: a level, a tick or Done. The keyboard's
	// clicks have no `detail`
	const lastSeen = useRef(view);
	const changedAt = useRef(-Infinity);
	const guardPresses = () => (changedAt.current = performance.now());
	useLayoutEffect(() => {
		if (lastSeen.current === view) return;
		lastSeen.current = view;
		guardPresses();
	}, [view]);
	const dropDoublePress = (e: MouseEvent) => {
		if (!e.detail || performance.now() - changedAt.current >= DOUBLE_PRESS_MS) return;
		e.preventDefault(); // a click on a tick would submit
		e.stopPropagation();
	};

	const style: CSSProperties & Record<`--${string}`, string> = {
		"--keyboard-offset": `${keyboardOffset}px`,
	};
	/** For an action that closes the bar at once. */
	const closing = (action: () => void) => (e: MouseEvent) => {
		if (e.detail && root.current) dropPressesIn(root.current.getBoundingClientRect());
		action();
	};
	const entryActions = (
		<>
			<Action icon="clear" label="Clear" isDisabled={!entry} onPress={clear} />
			<Action icon="move" label="Move" isDisabled={!entry} onPress={closing(move)} />
			<Action icon="duplicate" label="Duplicate" isDisabled={!entry} onPress={closing(duplicate)} />
		</>
	);
	return (
		<section
			ref={root}
			className="quick-bar"
			style={style}
			aria-label={`Quick actions: ${cellName}`}
			tabIndex={-1} // a click between the buttons keeps the focus here
		>
			{/* What the cell holds now, after an action whose button keeps the focus (T-10). New for each cell, so that it says
			    only changes: the cell itself is read when it is selected */}
			{!isLoading && (
				<p key={cellName} className="sr-only" aria-live="polite">
					{cellContent(target, entry)}
				</p>
			)}
			<Fieldset disabled={isPending}>
				<div
					className={`quick-bar__content ${view === "actions" || view === "more" ? "quick-bar__content--actions" : ""}`}
					onClickCapture={dropDoublePress}
					onMouseDownCapture={dropDoublePress} // it would focus an input
				>
					{view === "actions" && (
						<>
							{isWide ? (
								entryActions
							) : (
								<Action
									icon="more"
									label="More"
									isDisabled={!entry}
									opens="more"
									onPress={() => open("more")}
								/>
							)}
							<Action icon="edit" label="Edit" onPress={edit} />
							<Action icon="note" label="Note" opens="note" onPress={() => open("note")} />
							<Action icon="level" label="Level" opens="level" onPress={() => open("level")} />
							<Action
								icon="input"
								label={INPUT_LABELS[day]}
								isDisabled={!target.metrics.length || (entry?.details.length ?? 0) >= MAX_LINES}
								opens="input"
								onPress={() => open("input")}
							/>
							<Action
								icon="done"
								label="Done"
								isDisabled={day === "future" || !canMarkDone(entry)}
								onPress={setDone}
							/>
							<Action
								icon="close"
								label="Close"
								isPinned
								onPress={closing(() => {
									focusCell();
									close();
								})}
							/>
						</>
					)}
					{view === "more" && (
						<>
							<Button compact aria-label="Back" handler={goBack}>
								<Glyph name="back" />
							</Button>
							{entryActions}
						</>
					)}
					{view === "level" && !isLoading && (
						<LevelView
							// Opened anew when the level changes elsewhere: its inputs start from the stored one
							key={JSON.stringify(entry?.level ?? null)}
							target={target}
							day={day}
							entry={entry}
							setLevel={setLevel}
							onBack={goBack}
							onSwap={guardPresses}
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
