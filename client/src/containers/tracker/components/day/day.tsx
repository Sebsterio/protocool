import { getRecoveryLevel, recoveryTailDays } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@workout-optimizer/shared";

import getDateInfo from "@/utils/date";

import { Column, Entry } from "../index";

// `byCell` holds the entries on screen by id (`<date>:<targetId>`), `byTarget` the same by target.
interface DayProps {
	targets: Target[];
	/** Days from today. */
	day: number;
	byCell: Map<string, EntryData>;
	byTarget: Map<string, EntryData[]>;
}

const Day = ({ targets, day, byCell, byTarget }: DayProps) => {
	const { weekDay, monthDay, date } = getDateInfo(new Date(), day);

	return (
		<Column
			isToday={day === 0}
			head={[weekDay, monthDay]}
			body={targets.map((target) => {
				const targetEntries = byTarget.get(target.id) ?? [];
				const entry = byCell.get(`${date}:${target.id}`);
				return (
					<Entry
						key={target.id}
						date={date}
						target={target}
						entry={entry}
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
