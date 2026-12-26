import type { CellRef } from "@/contexts/modal";
import { getRecoveryLevel, recoveryTailDays } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { memo } from "react";

import getDateInfo, { fromLocalDate } from "@/utils/date";
import { trackerGridCellId } from "@/utils/tracker-cell";

import type { AimSource } from "../../use-aim";
import type { PreviewOf } from "../../use-transfer";
import { Column } from "../column";
import { Pill } from "../pill";

// `byCell` holds the entries on screen by id (`<date>:<targetId>`), `byTarget` the same by target.
interface DayProps {
	targets: Target[];
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	isToday: boolean;
	byCell: Map<string, EntryData>;
	byTarget: Map<string, EntryData[]>;
	pressCell: (cell: CellRef) => void;
	longPressCell: (cell: CellRef) => void;
	isPickingDate: boolean;
	/** The only row that can be picked from (D-8); null for any. */
	pickRow: string | null;
	/** The target whose cell on this day is copied or moved. */
	pickSourceTargetId: string | null;
	previewOf: PreviewOf;
	/** The target whose cell on this day the mouse or the keyboard points at while the user picks. */
	aimedTargetId: string | null;
	aimAt: (cell: CellRef, source: AimSource) => void;
	leaveAim: (cell: CellRef) => void;
	/** How many lines a pill has room for (A-20). */
	lineCount: number;
	/** The same for the selected pill (T-16). */
	selectedLines: number;
	/** The target whose cell on this day is selected. */
	selectedTargetId: string | null;
	/** The target whose cell on this day is the grid's Tab stop. */
	tabStopTargetId: string | null;
	onCellFocus: (cell: CellRef) => void;
}

const Day = ({
	targets,
	date,
	isToday,
	byCell,
	byTarget,
	pressCell,
	longPressCell,
	isPickingDate,
	pickRow,
	pickSourceTargetId,
	previewOf,
	aimedTargetId,
	aimAt,
	leaveAim,
	lineCount,
	selectedLines,
	selectedTargetId,
	tabStopTargetId,
	onCellFocus,
}: DayProps) => {
	const { weekDay, monthDay } = getDateInfo(fromLocalDate(date), 0);

	return (
		<Column
			isToday={isToday}
			head={[weekDay, monthDay]}
			isSelected={!!selectedTargetId}
			selectedCell={targets.findIndex((target) => target.id === selectedTargetId)}
			gridCellIds={targets.map((target) => trackerGridCellId(date, target.id))}
			body={targets.map((target) => {
				const targetEntries = byTarget.get(target.id) ?? [];
				const entry = byCell.get(`${date}:${target.id}`);
				return (
					<Pill
						key={target.id}
						date={date}
						isToday={isToday}
						target={target}
						entry={entry}
						pressCell={pressCell}
						longPressCell={longPressCell}
						isPickingDate={isPickingDate}
						isPickSource={target.id === pickSourceTargetId}
						previewOf={previewOf}
						isAimed={target.id === aimedTargetId}
						aimAt={aimAt}
						leaveAim={leaveAim}
						isDisabled={pickRow !== null && target.id !== pickRow}
						isSelected={target.id === selectedTargetId}
						lineCount={target.id === selectedTargetId ? selectedLines : lineCount}
						isTabStop={target.id === tabStopTargetId}
						onFocus={onCellFocus}
						recoveryLevel={getRecoveryLevel(
							date,
							targetEntries,
							recoveryTailDays(target, targetEntries)
						)}
					/>
				);
			})}
		/>
	);
};

// Scrolling renders the page for each column that passes the middle, mostly with the same props for each day (#153)
export default memo(Day);
