import type { CellRef } from "@/contexts/modal";
import { effectiveLevel } from "@/data/entry-utils";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { memo, useRef } from "react";
import type { CSSProperties, FocusEvent, PointerEvent } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { trackerCellId } from "@/utils/tracker-cell";
import { useLongPress } from "@/utils/use-long-press";

import type { AimSource } from "../../use-aim";
import { useRevealSelected } from "../../use-reveal-selected";
import type { PreviewOf } from "../../use-transfer";

import { PillContent } from "./pill-content";
import {
	cellName,
	getRecoveryLevelStyles,
	isSamePill,
	linesStateOf,
	shownLines,
} from "./pill.utils";

import "./pill.scss";

export interface PillProps {
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	isToday: boolean;
	target: Target;
	/** The entry to draw. None means none was loaded for this cell, not that the cell is empty. */
	entry?: EntryData;
	recoveryLevel: RecoveryLevel | null;
	/** Selects the cell, deselects it, or picks it as Duplicate's destination; its entry is read then. */
	pressCell: (cell: CellRef) => void;
	longPressCell: (cell: CellRef) => void;
	/** The pill is larger, over its neighbours (T-16). */
	isSelected: boolean;
	isPickingDate: boolean;
	/** Its entry is the one that is copied or moved. */
	isPickSource: boolean;
	/** What a press would leave here while the user picks. */
	previewOf: PreviewOf;
	/** The mouse is over it, or the keyboard's focus is on it, while the user picks (D-1). */
	isAimed: boolean;
	aimAt: (cell: CellRef, source: AimSource) => void;
	leaveAim: (cell: CellRef) => void;
	/** It can't be picked (D-8). The arrow keys still cross it. */
	isDisabled: boolean;
	/** How many lines there is room for (A-20). */
	lineCount: number;
	/** Tab reaches this cell; the arrow keys reach the others (T-12). */
	isTabStop: boolean;
	onFocus: (cell: CellRef) => void;
}

// The coloured box in a cell of the tracker, which shows the entry (T-6 to T-9, T-13). Its markers: `data-level`
// (planned or done) and `data-intensity` (the level snapshot's) on a cell with a level, `data-tail` (planned or done) on
// a cell a recovery tail shades, and `data-line` (log or plan) on each line of text, and `data-lines` on a cell that holds something but no level:
// planned while any of its lines isn't done, also a hidden one (T-23). Everything is drawn from the entry's own snapshot, never from the protocol (M-21).
const Pill = ({
	date,
	isToday,
	target,
	entry,
	recoveryLevel,
	pressCell,
	longPressCell,
	isSelected,
	isPickingDate,
	isPickSource,
	previewOf,
	isAimed,
	aimAt,
	leaveAim,
	isDisabled,
	lineCount,
	isTabStop,
	onFocus,
}: PillProps) => {
	const level = entry ? effectiveLevel(entry) : null;
	const state = levelState(level);
	// A cell with its own level shows no tail (T-9)
	const tail = level ? null : recoveryLevel;

	const isTarget = isAimed && isPickingDate && !isPickSource && !isDisabled;
	const preview = isTarget && !entry ? previewOf(target, date) : null;

	let pillClass = "pill";
	let pillStyles: CSSProperties = {};
	if (isSelected) pillClass += " pill--selected";
	if (isDisabled) pillClass += " pill--disabled";
	else if (isPickingDate && !isPickSource) pillClass += " pill--picking";
	if (isTarget) pillClass += " pill--aimed";
	if (state) pillClass += ` pill--activity pill--${state}`;
	else if (tail) {
		pillClass += ` pill--recovery pill--recovery-${tail.done ? "done" : "planned"}`;
		if (tail.afterLevel) pillClass += " pill--recovery-joined";
		pillStyles = getRecoveryLevelStyles(tail);
	}

	const lines = shownLines(target, entry, lineCount);
	const linesState = entry && !level ? linesStateOf(entry) : undefined;

	const pressHandlers = useLongPress(
		() => pressCell({ date, targetId: target.id }),
		// In the pick mode every press picks at once (T-15)
		isPickingDate ? undefined : () => longPressCell({ date, targetId: target.id })
	);

	const cell = { date, targetId: target.id };
	// A finger has nothing to hover with
	const aimByMouse = (e: PointerEvent, source: AimSource) => {
		if (isPickingDate && e.pointerType !== "touch") aimAt(cell, source);
	};

	const pill = useRef<HTMLButtonElement>(null);
	useRevealSelected(pill, isSelected, lines.shown.length);

	return (
		<button
			type="button"
			ref={pill}
			id={trackerCellId(date, target.id)}
			tabIndex={isTabStop ? 0 : -1}
			className={pillClass}
			style={pillStyles}
			{...pressHandlers}
			onFocus={(e: FocusEvent) => {
				if (isPickingDate && e.currentTarget.matches(":focus-visible")) aimAt(cell, "focus");
				onFocus(cell);
			}}
			onBlur={() => leaveAim(cell)}
			onPointerEnter={(e: PointerEvent) => aimByMouse(e, "enter")}
			onPointerMove={(e: PointerEvent) => {
				aimByMouse(e, "move"); // also when the pick mode started with the mouse on the cell
				pressHandlers.onPointerMove(e);
			}}
			onPointerLeave={() => {
				leaveAim(cell);
				pressHandlers.onPointerLeave();
			}}
			aria-disabled={isDisabled || undefined}
			data-level={state ?? undefined}
			data-intensity={level?.intensity}
			data-lines={linesState}
			data-tail={tail ? (tail.done ? "done" : "planned") : undefined}
		>
			<span className="sr-only">{cellName(target, date, entry, { isToday, tail })}</span>

			<PillContent target={target} entry={entry} lineCount={lineCount} />
			{preview && <Preview target={target} entry={preview} lineCount={lineCount} />}
		</button>
	);
};

interface PreviewProps {
	target: Target;
	entry: EntryData;
	lineCount: number;
}

// The copy as it would be in the cell, faded: a pill in the pill (D-1). The cell's name doesn't tell of it
const Preview = ({ target, entry, lineCount }: PreviewProps) => {
	const state = levelState(effectiveLevel(entry));
	return (
		<span
			className={`pill pill--preview ${state ? `pill--activity pill--${state}` : ""}`}
			data-lines={state ? undefined : linesStateOf(entry)}
			aria-hidden="true"
		>
			<PillContent target={target} entry={entry} lineCount={lineCount} />
		</span>
	);
};

// By what it shows: a read of the entries makes new objects for all of them, also when one entry or one day is new (#153)
export default memo(Pill, isSamePill);
