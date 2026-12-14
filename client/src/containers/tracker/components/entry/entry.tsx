import type { CellRef } from "@/contexts/modal";
import type { RecoveryLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@workout-optimizer/shared";
import type { CSSProperties } from "react";

import { levelState } from "@/containers/entry-modal/entry-modal.utils";
import { trackerCellId } from "@/utils/tracker-cell";

import { cellName, getIntensity, getRecoveryLevelStyles, shownLines } from "./entry.utils";

import "./entry.scss";

export interface EntryProps {
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	target: Target;
	/** The entry to draw. None means none was loaded for this cell, not that the cell is empty. */
	entry?: EntryData;
	recoveryLevel: RecoveryLevel | null;
	/** Opens the cell, or picks it as Duplicate's destination; its entry is read then. */
	openCell: (cell: CellRef) => void;
	isPickingDate: boolean;
	/**
	 * Its day is in full view. Tab skips the others: focusing one would scroll the days, which draws more of them, so Tab
	 * would jump away from today and might never leave the table.
	 */
	isTabStop: boolean;
}

// One cell of the tracker (T-6 to T-9). Its markers: `data-level` (planned or done) and `data-intensity` (the level
// snapshot's) on a cell with a level, `data-tail` (planned or done) on a cell a recovery tail shades, and `data-line`
// (log or plan) on each line of text. Everything is drawn from the entry's own snapshot, never from the protocol (M-21).
const Entry = ({
	date,
	target,
	entry,
	recoveryLevel,
	openCell,
	isPickingDate,
	isTabStop,
}: EntryProps) => {
	const level = entry?.level ?? null;
	const state = levelState(level);
	// A cell with its own level shows no tail (T-9)
	const tail = level ? null : recoveryLevel;

	let entryClass = "entry";
	let entryStyles: CSSProperties = {};
	if (isPickingDate) entryClass += " entry--selecting";
	if (state) entryClass += ` entry--activity entry--${state}`;
	else if (tail) {
		entryClass += ` entry--recovery entry--recovery-${tail.done ? "done" : "planned"}`;
		entryStyles = getRecoveryLevelStyles(tail);
	}

	const lines = shownLines(target, entry);

	return (
		<button
			type="button"
			id={trackerCellId(date, target.id)}
			tabIndex={isTabStop ? undefined : -1}
			className={entryClass}
			style={entryStyles}
			onClick={() => openCell({ date, targetId: target.id })}
			data-level={state ?? undefined}
			data-intensity={level?.intensity}
			data-tail={tail ? (tail.done ? "done" : "planned") : undefined}
		>
			<span className="sr-only">{cellName(target, date, entry, lines)}</span>

			{/* Intensity marker */}
			{level && (
				<span
					className={`entry__exercise entry__exercise--intensity-${getIntensity(level.intensity)}`}
				/>
			)}

			{lines.shown.length > 0 && (
				<span className="entry__details" aria-hidden="true">
					{lines.shown.map((line, i) => (
						<span key={i} className={`entry__line entry__line--${line.kind}`} data-line={line.kind}>
							{line.text}
						</span>
					))}
					{lines.more > 0 && <span className="entry__line">…</span>}
				</span>
			)}
		</button>
	);
};

export default Entry;
