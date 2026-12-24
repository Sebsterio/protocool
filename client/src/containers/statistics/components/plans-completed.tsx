import { formatWeekday } from "@/utils/date";

import type { Completion, PlansCompleted as PlansCompletedData } from "../statistics.utils";

import { Chart, Mark, Readout, usePick } from "./chart";

const percentOf = ({ done, all }: Completion) => `${Math.round((done / all) * 100)}%`;
const linesText = ({ done, all }: Completion) =>
	`${done} of ${all} ${all === 1 ? "line" : "lines"}`;

// The share of plans completed (S-4)
export const PlansCompleted = ({ plans: { days, total } }: { plans: PlansCompletedData }) => {
	const items = days.map((day) => ({
		...day,
		key: day.date,
		value: day.all ? `${percentOf(day)}, ${linesText(day)}` : "no lines",
		when: formatWeekday(day.date),
	}));
	const { picked, pick } = usePick(items);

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
				scale={["100%", "50%", "0%"]}
				axis={items.map(({ key }) => ({ key, text: String(Number(key.slice(-2))) }))}
				onLeave={() => pick(null)}
			>
				{items.map((item) => (
					<Mark
						key={item.key}
						item={item}
						isPicked={item === picked}
						pick={pick}
						className="chart__column"
					>
						{item.all > 0 && (
							<span className="chart__track">
								<span className="chart__bar" style={{ height: percentOf(item) }} />
							</span>
						)}
					</Mark>
				))}
			</Chart>
			<p className="statistics__note">
				Done lines out of all lines that day, for all targets. Days without lines stay empty.
			</p>
		</section>
	);
};
