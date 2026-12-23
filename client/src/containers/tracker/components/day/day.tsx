import type { CellRef } from "@/contexts/modal";
import { getRecoveryLevel, recoveryTailDays } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";

import getDateInfo, { fromLocalDate } from "@/utils/date";
import { trackerGridCellId } from "@/utils/tracker-cell";

import { Column, Entry } from "../index";

// `byCell` holds the entries on screen by id (`<date>:<targetId>`), `byTarget` the same by target.
interface DayProps {
	targets: Target[];
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	isToday: boolean;
	byCell: Map<string, EntryData>;
	byTarget: Map<string, EntryData[]>;
	openCell: (cell: CellRef) => void;
	isPickingDate: boolean;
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
	openCell,
	isPickingDate,
	tabStopTargetId,
	onCellFocus,
}: DayProps) => {
	const { weekDay, monthDay } = getDateInfo(fromLocalDate(date), 0);

	return (
		<Column
			isToday={isToday}
			head={[weekDay, monthDay]}
			gridCellIds={targets.map((target) => trackerGridCellId(date, target.id))}
			body={targets.map((target) => {
				const targetEntries = byTarget.get(target.id) ?? [];
				const entry = byCell.get(`${date}:${target.id}`);
				return (
					<Entry
						key={target.id}
						date={date}
						target={target}
						entry={entry}
						openCell={openCell}
						isPickingDate={isPickingDate}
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

export default Day;
