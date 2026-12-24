import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { useMemo, useState } from "react";

import { formatDay, formatWeekday } from "@/utils/date";

import { getVolume, numberMetrics } from "../statistics.utils";

import { Chart, Mark, Readout, usePick } from "./chart";
import { Choice } from "./choice";
import { formatNumber, formatTick, scaleFromZero } from "./scale";

interface VolumeChartProps {
	target: Target;
	entries: EntryData[];
	today: string;
}

const SPANS: { value: "day" | "week"; text: string }[] = [
	{ value: "day", text: "Daily" },
	{ value: "week", text: "Weekly" },
];

// A target's volume (S-5)
export const VolumeChart = ({ target, entries, today }: VolumeChartProps) => {
	const [per, setPer] = useState<"day" | "week">("day");
	const volumes = useMemo(
		() => getVolume(entries, target, per, today),
		[entries, target, per, today]
	);

	const items = volumes.map(({ from, to, volume }, i) => {
		const dayText = String(Number(from.slice(-2)));
		const isThisWeek = i === volumes.length - 1;
		return {
			key: from,
			volume,
			value: formatNumber(volume),
			when:
				per === "day"
					? formatWeekday(from)
					: isThisWeek
						? "this week so far"
						: `${formatDay(from, today)} to ${formatDay(to, today)}`,
			// Eight dates don't fit side by side on a phone: every second one, this week's included
			axisText: per === "day" ? dayText : i % 2 ? formatDay(from, from) : "",
		};
	});
	const { picked, pick } = usePick(items);
	const total = volumes.reduce((sum, { volume }) => sum + volume, 0);
	const { step, top } = scaleFromZero(Math.max(...volumes.map(({ volume }) => volume)));

	return (
		<div className="statistics__chart">
			<div className="statistics__bar">
				<h4>Volume</h4>
				<Choice label="Volume per" options={SPANS} value={per} onChoose={setPer} />
			</div>
			<Readout
				value={picked?.value ?? formatNumber(total)}
				text={picked?.when ?? (per === "day" ? "last 14 days" : "last 8 weeks")}
			/>
			<Chart
				scale={[formatTick(top), formatTick(step), "0"]}
				axis={items.map(({ key, axisText }) => ({ key, text: axisText }))}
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
						<span className="chart__bar" style={{ height: `${(item.volume / top) * 100}%` }} />
					</Mark>
				))}
			</Chart>
			<p className="statistics__note">
				{numberMetrics(target)
					.map(({ label }) => label)
					.join(" × ")}
				, added up over the done lines. Empty and zero values are left out.
				{per === "week" && " Weeks run Monday to Sunday."}
			</p>
		</div>
	);
};
