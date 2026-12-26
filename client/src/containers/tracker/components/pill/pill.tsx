import type { CellRef } from "@/contexts/modal";
import { SEPARATOR } from "@/data/entry-utils";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { Fragment, memo, useRef } from "react";
import type { CSSProperties } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { trackerCellId } from "@/utils/tracker-cell";

import { useLongPress } from "../../use-long-press";
import { useRevealSelected } from "../../use-reveal-selected";

import {
	cellName,
	getIntensity,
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
	isDisabled,
	lineCount,
	isTabStop,
	onFocus,
}: PillProps) => {
	const level = entry?.level ?? null;
	const state = levelState(level);
	// A cell with its own level shows no tail (T-9)
	const tail = level ? null : recoveryLevel;

	let pillClass = "pill";
	let pillStyles: CSSProperties = {};
	if (isSelected) pillClass += " pill--selected";
	if (isDisabled) pillClass += " pill--disabled";
	else if (isPickingDate) pillClass += " pill--picking";
	if (state) pillClass += ` pill--activity pill--${state}`;
	else if (tail) {
		pillClass += ` pill--recovery pill--recovery-${tail.done ? "done" : "planned"}`;
		if (tail.afterLevel) pillClass += " pill--recovery-joined";
		pillStyles = getRecoveryLevelStyles(tail);
	}

	const lines = shownLines(target, entry, lineCount);
	const hasNote = !!entry?.notes;
	const linesState = entry && !level ? linesStateOf(entry) : undefined;
	const detailsStyles: CSSProperties & Record<`--${string}`, number> = {
		"--count-digits": lines.more > 9 ? 2 : 1,
	};

	const pressHandlers = useLongPress(
		() => pressCell({ date, targetId: target.id }),
		// In the pick mode every press picks at once (T-15)
		isPickingDate ? undefined : () => longPressCell({ date, targetId: target.id })
	);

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
			onFocus={() => onFocus({ date, targetId: target.id })}
			{...pressHandlers}
			aria-disabled={isDisabled || undefined}
			data-level={state ?? undefined}
			data-intensity={level?.intensity}
			data-lines={linesState}
			data-tail={tail ? (tail.done ? "done" : "planned") : undefined}
		>
			<span className="sr-only">{cellName(target, date, entry, { isToday, tail })}</span>

			{/* Intensity marker */}
			{level && (
				<span
					className={`pill__exercise pill__exercise--intensity-${getIntensity(level.intensity)}`}
				/>
			)}

			{lines.shown.length > 0 && (
				<span
					className={`pill__details ${hasNote || lines.more ? "pill__details--signed" : ""}`}
					style={detailsStyles}
					aria-hidden="true"
				>
					<span className="pill__lines">
						{lines.shown.map((line, i) => (
							<span
								key={i}
								className={`pill__line pill__line--${line.kind} pill__line--length-${line.length}`}
								data-line={line.kind}
							>
								{line.text.split(SEPARATOR).map((value, j) => (
									<Fragment key={j}>
										{j > 0 && <span className="pill__separator">{SEPARATOR}</span>}
										{value}
									</Fragment>
								))}
							</span>
						))}
					</span>
				</span>
			)}
			{hasNote && (
				<svg className="pill__note" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
				</svg>
			)}
			{lines.more > 0 && (
				<span className="pill__more" aria-hidden="true">
					+{lines.more}
				</span>
			)}
		</button>
	);
};

// By what it shows: a read of the entries makes new objects for all of them, also when one entry or one day is new (#153)
export default memo(Pill, isSamePill);
