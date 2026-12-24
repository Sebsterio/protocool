import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { useMemo, useState } from "react";

import { addDays, daysBetween, formatDay, formatWeekday } from "@/utils/date";

import { HIGHEST_DAYS, getHighest, numberMetrics } from "../statistics.utils";

import { Chart, Mark, Readout, usePick } from "./chart";
import { Choice } from "./choice";
import { formatNumber, formatTick, scaleAround } from "./scale";

interface HighestChartProps {
	target: Target;
	entries: EntryData[];
	today: string;
}

// Room for half a point at both ends, in percent of the width
const MARGIN = 3;
const LAST = HIGHEST_DAYS - 1;

// A metric's highest value per day (S-6)
export const HighestChart = ({ target, entries, today }: HighestChartProps) => {
	const metrics = numberMetrics(target);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const { metric, days } = useMemo(() => {
		const all = numberMetrics(target).map((metric) => ({
			metric,
			days: getHighest(entries, target, metric, today),
		}));
		// At first the last metric that has values, which is the weight of a usual target, or the reps without weights
		return (
			all.find(({ metric }) => metric.id === pickedId) ??
			all.findLast(({ days }) => days.length > 0) ??
			all[all.length - 1]
		);
	}, [entries, target, today, pickedId]) ?? { days: [] };

	const first = addDays(today, -LAST);
	const { base, step } = scaleAround(days.map(({ value }) => value));
	const items = days.map(({ date, value }) => ({
		key: date,
		value: `${formatNumber(value)} ${metric?.label}`,
		when: formatWeekday(date),
		x: MARGIN + (daysBetween(first, date) / LAST) * (100 - 2 * MARGIN),
		y: 100 - ((value - base) / (2 * step)) * 100,
	}));
	const { picked, pick } = usePick(items);
	const latest = items.at(-1);
	const shown = picked ?? latest;

	return (
		<div className="statistics__chart">
			<div className="statistics__bar">
				<h4>Highest per day</h4>
				<Choice
					label="Metric"
					options={metrics.map(({ id, label }) => ({ value: id, text: label }))}
					value={metric?.id}
					onChoose={setPickedId}
				/>
			</div>
			{shown ? (
				<Readout
					value={shown.value}
					text={shown === picked ? shown.when : `latest, ${shown.when}`}
				/>
			) : (
				<Readout value="None" text="No values, last 8 weeks" />
			)}
			<Chart
				isLine
				scale={
					latest
						? [formatTick(base + 2 * step), formatTick(base + step), formatTick(base)]
						: ["", "", ""]
				}
				axis={[0, 18, 37, LAST].map((days) => {
					const date = addDays(first, days);
					return { key: date, text: formatDay(date, date) };
				})}
				onLeave={() => pick(null)}
			>
				<svg className="chart__line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
					<polyline points={items.map(({ x, y }) => `${x},${y}`).join(" ")} />
				</svg>
				{items.map((item) => (
					<Mark
						key={item.key}
						item={item}
						isPicked={item === shown}
						pick={pick}
						className="chart__point"
						style={{ left: `${item.x}%`, top: `${item.y}%` }}
					>
						<span className="chart__dot" />
					</Mark>
				))}
			</Chart>
			<p className="statistics__note">
				The highest value in a done line each day, last 8 weeks. Empty and zero values are left out.
			</p>
		</div>
	);
};
