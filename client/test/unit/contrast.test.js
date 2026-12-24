// Contrast of the colour tokens in all 6 combinations of theme and mode (A-14, ADR 0036). axe checks the rendered pages,
// but calls text over a gradient "incomplete", so the recovery tails depend on this test.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/style/tokens.css", import.meta.url), "utf8").replace(
	/\/\*[\s\S]*?\*\//g,
	""
);

// The colour tokens of every block with this selector, as { name: [light, dark] }
function tokens(selector) {
	const found = {};
	for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
		for (const [, name, light, dark] of body.matchAll(
			/--color-([\w-]+):\s*light-dark\((#[\da-f]+), (#[\da-f]+)\)/g
		))
			found[name] = [light, dark];
	}
	return found;
}

const THEMES = ["sky", "mint", "ember"];
const MODES = ["light", "dark"];
const themeTokens = Object.fromEntries(
	THEMES.map((theme) => [theme, tokens(`[data-theme="${theme}"]`)])
);

// WCAG 2.2: relative luminance and contrast ratio
function luminance(hex) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
	const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (light + 0.05) / (dark + 0.05);
}

function mix(from, to, share) {
	const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
	const mixed = [1, 3, 5].map((i) =>
		Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * share)
	);
	return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

const CELLS = ["done", "planned", "cell-empty", "cell-empty-end"];
const SURFACES = [
	"background",
	"accent-soft",
	"surface-card",
	"surface-input",
	"surface-button",
	"surface-disabled",
	"surface-selected",
	"level-selected",
];

// [foreground, backgrounds, minimum ratio]
const PAIRS = [
	// Text
	["cell-log", CELLS, 4.5],
	["cell-plan", CELLS, 4.5],
	["text", [...SURFACES, ...CELLS], 4.5],
	["text-strong", ["background"], 4.5],
	["text-weak", SURFACES, 4.5],
	["on-accent", ["accent"], 4.5],
	["error-text", ["error-surface"], 4.5],
	// The Vivid skin (A-24). The text in a cell without a level is on the background, or on a done tail (below)
	["on-vivid-done", ["vivid-done"], 4.5],
	["on-vivid-planned", ["vivid-planned"], 4.5],
	// Parts of controls
	["accent", ["background", "accent-soft", "surface-card"], 4.5],
	["border", ["background", "surface-input", "accent-soft", "surface-card", "surface-disabled"], 3],
	[
		"border-strong",
		["background", "surface-selected", "surface-input", "accent-soft", "surface-disabled"],
		3,
	],
	["focus", [...SURFACES, "error-surface"], 3],
	["toggle-thumb", ["background"], 3],
	["level-border", ["background", "level-selected"], 3],
	["spinner-indicator", ["background"], 3],
	// A planned pill's dashed border (T-6), and a planned tail's line in Vivid (T-7)
	["cell-plan", ["planned"], 3],
	["on-vivid-planned", ["vivid-planned", "background"], 3],
	["border", ["vivid-planned"], 3],
	["error-border", ["background", "error-surface"], 3],
];

it("A-10: every theme sets the same colours, each for light and dark", () => {
	const names = [
		"background",
		"accent",
		"accent-soft",
		"surface-card",
		"on-accent",
		"done",
		"planned",
	];
	names.push("vivid-done", "vivid-planned", "on-vivid-planned", "vivid-tail");
	for (const theme of THEMES) expect(Object.keys(themeTokens[theme]), theme).toEqual(names);
});

describe.each(THEMES)("A-14: %s", (theme) => {
	it.each(MODES)("has enough contrast in %s mode", (mode) => {
		const all = { ...tokens(":root"), ...themeTokens[theme] };
		const colour = (name) => {
			const value = all[name]?.[MODES.indexOf(mode)];
			if (!/^#[\da-f]{6}$/.test(value ?? "")) throw new Error(`--color-${name}: ${value}`);
			return value;
		};
		const tooLow = PAIRS.flatMap(([foreground, backgrounds, minimum]) =>
			backgrounds
				.map((background) => ({
					pair: `${foreground} on ${background}`,
					ratio: contrast(colour(foreground), colour(background)),
				}))
				.filter(({ ratio }) => ratio < minimum)
				.map(({ pair, ratio }) => `${pair}: ${ratio.toFixed(2)} < ${minimum}`)
		);
		expect(tooLow).toEqual([]);

		// A recovery tail runs from its state's colour to the empty cell's (T-7): the text on it, at every tenth
		for (const text of ["cell-log", "cell-plan"])
			for (const state of ["done", "planned"])
				for (let step = 0; step <= 10; step++) {
					const at = mix(colour(state), colour("cell-empty"), step / 10);
					expect(contrast(colour(text), at), `${text}, ${state} tail`).toBeGreaterThanOrEqual(4.5);
				}
		// In Vivid it runs from its own colour to the page's
		for (let step = 0; step <= 10; step++) {
			const at = mix(colour("vivid-tail"), colour("background"), step / 10);
			expect(contrast(colour("text"), at), "Vivid's done tail").toBeGreaterThanOrEqual(4.5);
		}
	});
});
