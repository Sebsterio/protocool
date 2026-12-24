import { formatWeekday } from "@/utils/date";

import type { Completion, PlansCompleted as PlansCompletedData } from "../statistics.utils";

import { Chart, Readout, columnX, usePick } from "./chart";

// 100% only when all are done
const percentOf = ({ done, all }: Completion) =>
	`${done === all ? 100 : Math.min(99, Math.round((done / all) * 100))}%`;
const linesText = ({ done, all }: Completion) =>
	`${done} of ${all} ${all === 1 ? "line" : "lines"}`;

// The share of plans completed (S-4)
export const PlansCompleted = ({ plans: { days, total } }: { plans: PlansCompletedData }) => {
	const items = days.map((day, i) => ({
		...day,
		key: day.date,
		value: day.all ? `${percentOf(day)}, ${linesText(day)}` : "no lines",
		when: formatWeekday(day.date),
		x: columnX(i, days.length),
	}));
	const { picked, ...pick } = usePick(items);

	const shown = picked ?? total;
	const when = picked?.when ?? "last 14 days";
	return (
		<section className="statistics__section" aria-labelledby="statistics-plans">
			<h3 id="statistics-plans">Plans completed</h3>
			<Readout
				value={shown.all ? percentOf(shown) : "None"}
				text={shown.all ? `${linesText(shown)}, ${when}` : `No lines, ${when}`}
			/>
			<Chart
				label="Plans completed per day"
				kind="bars"
				scale={["100%", "50%", "0%"]}
				axis={items.map(({ key }) => ({ key, text: String(Number(key.slice(-2))) }))}
				items={items}
				shown={picked}
				pick={pick}
			>
				{(item) =>
					item.all > 0 && (
						<span className="chart__track">
							<span className="chart__bar" style={{ height: percentOf(item) }} />
						</span>
					)
				}
			</Chart>
			<p className="statistics__note">
				Done lines out of all lines that day, for all targets. Days without lines stay empty.
			</p>
		</section>
	);
};
