import { useId, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";

/** One day, or one week, of a chart. */
export interface ChartItem {
	key: string;
	/** Shown above the chart while the item is picked, and its accessible name: "310", "Wed 23 Dec". */
	value: string;
	when: string;
	/** Where its middle is, in percent of the chart's width. */
	x: number;
	/** For a point of a line, in percent from the top. A bar fills its column. */
	y?: number;
}

/** The middle of a bar's column. */
export const columnX = (index: number, count: number) => ((index + 0.5) / count) * 100;

/** The item that the mouse or the focus, which a tap gives too, came to last. When the mouse leaves, the focused one. */
export function usePick<Item extends ChartItem>(items: Item[]) {
	const [hovered, setHovered] = useState<string | null>(null);
	const [focused, setFocused] = useState<string | null>(null);
	const find = (key: string | null) => items.find((item) => item.key === key);
	// Its day is gone, for example deleted on another device, and the focus with it
	if (focused !== null && !find(focused)) setFocused(null);
	return { picked: find(hovered) ?? find(focused), setHovered, setFocused };
}

/** What the chart says in words: the picked item, or the whole. */
export const Readout = ({ value, text }: { value: string; text: string }) => (
	<p className="statistics__readout">
		<span className="statistics__value">{value}</span>
		<span>{text}</span>
	</p>
);

interface ChartProps<Item extends ChartItem> {
	/** The chart's name for screen readers. */
	label: string;
	/** The labels of the horizontal lines: top, middle, bottom. */
	scale: [string, string, string];
	/** The labels under the chart: one per bar, or for a line some dates spread over the width. */
	axis: { key: string; text: string }[];
	kind: "bars" | "line";
	items: Item[];
	/** The item that is drawn as picked. */
	shown: Item | undefined;
	pick: Pick<ReturnType<typeof usePick>, "setHovered" | "setFocused">;
	children: (item: Item) => ReactNode;
}

/**
 * The lines, the scale, the axis and the marks. A day can be a few pixels wide, so the chart itself takes the pointer and
 * picks the nearest item. The marks are for the keyboard and for screen readers: one Tab stop, then the arrow keys.
 */
export const Chart = <Item extends ChartItem>(props: ChartProps<Item>) => {
	const { label, scale, axis, kind, items, shown, pick, children } = props;
	const idPrefix = useId();
	const [lastFocused, setLastFocused] = useState<string | null>(null);
	const tabStop = items.find(({ key }) => key === lastFocused) ?? items.at(-1);

	const nearest = (e: MouseEvent) => {
		const { left, width } = e.currentTarget.getBoundingClientRect();
		const x = ((e.clientX - left) / width) * 100;
		const distance = (item: Item) => Math.abs(item.x - x);
		return items.reduce<Item | undefined>(
			(best, item) => (best && distance(best) <= distance(item) ? best : item),
			undefined
		);
	};
	const focus = (item: Item | undefined) =>
		item && document.getElementById(idPrefix + item.key)?.focus({ preventScroll: true });

	const move = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Alt+Left goes back a page
		const last = items.length - 1;
		const current = items.findIndex(({ key }) => key === tabStop?.key);
		const next = {
			ArrowLeft: Math.max(current - 1, 0),
			ArrowRight: Math.min(current + 1, last),
			Home: 0,
			End: last,
		}[e.key];
		if (next === undefined) return;
		e.preventDefault();
		pick.setHovered(null); // also at the end of the chart, where the focus stays
		focus(items[next]);
	};

	const markStyle = ({ x, y }: Item): CSSProperties | undefined =>
		y === undefined ? undefined : { left: `${x}%`, top: `${y}%` };

	return (
		<div className="chart">
			<div className="chart__scale" aria-hidden="true">
				{scale.map((text, i) => (
					<span key={i}>{text}</span>
				))}
			</div>
			<div
				role="toolbar"
				aria-label={label}
				className="chart__plot"
				onMouseMove={(e) => pick.setHovered(nearest(e)?.key ?? null)}
				onMouseLeave={() => pick.setHovered(null)}
				onClick={(e) => focus(nearest(e))}
				onKeyDown={move}
				onBlur={() => pick.setFocused(null)}
			>
				{kind === "line" && (
					<svg className="chart__line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
						<polyline points={items.map(({ x, y }) => `${x},${y}`).join(" ")} />
					</svg>
				)}
				{items.map((item) => (
					<button
						key={item.key}
						id={idPrefix + item.key}
						type="button"
						tabIndex={item === tabStop ? 0 : -1}
						className={`chart__mark chart__mark--${kind}${item === shown ? " chart__mark--picked" : ""}`}
						style={markStyle(item)}
						aria-label={`${item.when}: ${item.value}`}
						onFocus={() => {
							setLastFocused(item.key);
							pick.setFocused(item.key);
							pick.setHovered(null);
						}}
						// Only a screen reader or the keyboard clicks the button itself
						onClick={(e) => {
							e.stopPropagation();
							e.currentTarget.focus();
						}}
					>
						{children(item)}
					</button>
				))}
			</div>
			<div className={`chart__axis${kind === "line" ? " chart__axis--spread" : ""}`} aria-hidden>
				{axis.map(({ key, text }) => (
					<span key={key}>{text}</span>
				))}
			</div>
		</div>
	);
};
