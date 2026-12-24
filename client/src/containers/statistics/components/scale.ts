// Round numbers for a chart's three horizontal lines.

const compact = new Intl.NumberFormat("en-US", { notation: "compact" });

export const formatNumber = (value: number) => value.toLocaleString("en-US");
/** Short enough for the space left of a chart. */
export const formatTick = (value: number) =>
	value < 100_000 ? formatNumber(value) : compact.format(value);

/** The smallest of 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, … that is at least `value`. */
function roundUp(value: number): number {
	const power = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(value, 1))));
	const steps = power === 1 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
	return (steps.find((step) => step * power >= value) ?? 10) * power;
}

/** For bars, which start at 0. */
export function scaleFromZero(highest: number) {
	const step = roundUp(highest / 2);
	return { step, top: 2 * step };
}

/** For a line: the three lines are `base`, `base + step` and `base + 2 * step`, close around the values. */
export function scaleAround(values: number[]) {
	if (!values.length) return { base: 0, step: 1 };
	const lowest = Math.min(...values);
	const highest = Math.max(...values);
	// One value, or the same every day: in the middle, unless that would start below 0
	if (lowest === highest) return { base: Math.max(0, lowest - 1), step: 1 };
	let step = roundUp((highest - lowest) / 2);
	const baseOf = () => Math.floor(lowest / step) * step;
	while (baseOf() + 2 * step < highest) step = roundUp(step + 1);
	return { base: baseOf(), step };
}
