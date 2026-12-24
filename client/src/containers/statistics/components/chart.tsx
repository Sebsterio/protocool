import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";

/** One day, or one week, of a chart. */
export interface ChartItem {
	key: string;
	/** Shown above the chart while the item is picked, and its accessible name: "310", "Wed 23 Dec". */
	value: string;
	when: string;
}

/** The item under the pointer, with the focus or tapped last; none after leaving the chart. */
export function usePick<Item extends ChartItem>(items: Item[]) {
	const [key, setKey] = useState<string | null>(null);
	return { picked: items.find((item) => item.key === key), pick: setKey };
}

/** What the chart says in words: the picked item, or the whole. */
export const Readout = ({ value, text }: { value: string; text: string }) => (
	<p className="statistics__readout">
		<span className="statistics__value">{value}</span>
		<span>{text}</span>
	</p>
);

interface ChartProps {
	/** The labels of the horizontal lines: top, middle, bottom. */
	scale: [string, string, string];
	/** The labels under the chart: one per bar, or for a line some dates spread over the width. */
	axis: { key: string; text: string }[];
	isLine?: boolean;
	onLeave: () => void;
	children: ReactNode;
}

/** The lines, the scale and the axis around the marks. */
export const Chart = ({ scale, axis, isLine = false, onLeave, children }: ChartProps) => (
	<div className="chart">
		<div className="chart__scale" aria-hidden="true">
			{scale.map((text, i) => (
				<span key={i}>{text}</span>
			))}
		</div>
		<div className="chart__plot" onMouseLeave={onLeave} onBlur={onLeave}>
			{children}
		</div>
		<div className={`chart__axis${isLine ? " chart__axis--spread" : ""}`} aria-hidden="true">
			{axis.map(({ key, text }) => (
				<span key={key}>{text}</span>
			))}
		</div>
	</div>
);

interface MarkProps {
	item: ChartItem;
	isPicked: boolean;
	pick: (key: string) => void;
	className: string;
	style?: CSSProperties;
	children: ReactNode;
}

/** A bar's column or a point of a line: larger than what is drawn, so that it can be hit. */
export const Mark = ({ item, isPicked, pick, className, style, children }: MarkProps) => (
	<button
		type="button"
		className={`${className}${isPicked ? ` ${className}--picked` : ""}`}
		style={style}
		aria-label={`${item.when}: ${item.value}`}
		onClick={() => pick(item.key)}
		onFocus={() => pick(item.key)}
		onMouseEnter={() => pick(item.key)}
	>
		{children}
	</button>
);
