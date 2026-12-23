// The tracker's rows and cells (spec: tracker.md, T-4, T-6, T-8). Written before the code (#160); #162 built the cell
// display.
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	NOW,
	PAST,
	PROTOCOL_ID,
	ROW,
	SECRET,
	SQUATS,
	STRETCH,
	TWINS,
	YOGA,
	cellButton,
	cellWrapper,
	entryLevel,
	fixToday,
	line,
	scrollAhead,
	setupTracker,
} from "./entry-support.js";
import { withProtocol } from "./seed.js";

fixToday();

// The attribute of the cell, wherever the cell puts it (on the cell element or inside it)
const attrOf = (wrapper, name) =>
	(wrapper.matches(`[${name}]`) ? wrapper : wrapper.querySelector(`[${name}]`))?.getAttribute(
		name
	) ?? null;
const lines = (wrapper) => [...wrapper.querySelectorAll("[data-line]")];

describe("Tracker rows", () => {
	it.each(["{Enter}", " "])(
		"T-10: %s opens a named row header and cell and Escape restores focus",
		async (key) => {
			const { user } = await setupTracker();
			act(() => screen.getByRole("button", { name: "Show target names" }).focus());
			await user.tab();
			const header = screen.getByRole("button", { name: "Edit squats" });
			expect(header).toHaveFocus();
			await user.keyboard(key);
			await screen.findByRole("heading", { name: "Edit Target" });
			await user.keyboard("{Escape}");
			expect(header).toHaveFocus();
			const cell = screen.getByRole("button", { name: "squats, Tue Dec 08 2026, empty" });
			await user.tab();
			await user.keyboard("{ArrowLeft}{ArrowLeft}");
			expect(cell).toHaveFocus();
			await user.keyboard(key);
			await screen.findByRole("heading", { name: "Add entry" });
			await user.keyboard("{Escape}");
			expect(cell).toHaveFocus();
		}
	);

	it("T-12: Tab stops once at the row headers and once at the cells, and returns to the last one", async () => {
		const { container, user } = await setupTracker();
		const toggle = screen.getByRole("button", { name: "Show target names" });
		const header = (name) => screen.getByRole("button", { name: `Edit ${name}` });
		act(() => toggle.focus());
		await user.tab();
		expect(header("squats")).toHaveFocus();
		await user.keyboard("{ArrowUp}");
		expect(header("squats")).toHaveFocus();
		await user.keyboard("{ArrowDown}{ArrowDown}");
		expect(header("yoga")).toHaveFocus();

		await user.tab();
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
		await user.keyboard("{ArrowUp}");
		expect(cellButton(container, NOW, ROW.squats)).toHaveFocus();
		await user.keyboard("{ArrowDown}{ArrowRight}");
		expect(cellButton(container, FUTURE, ROW.stretch)).toHaveFocus();
		await user.tab();
		expect(screen.getByRole("button", { name: /^Sync status/ })).toHaveFocus();

		await user.tab({ shift: true });
		expect(cellButton(container, FUTURE, ROW.stretch)).toHaveFocus();
		await user.tab({ shift: true });
		expect(header("yoga")).toHaveFocus();
		await user.tab({ shift: true });
		expect(toggle).toHaveFocus();
	});

	it("T-12: an arrow with a modifier stays a shortcut of the browser", async () => {
		const { container, user } = await setupTracker();
		const cell = cellButton(container, NOW, ROW.squats);
		act(() => cell.focus());
		await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
		expect(cell).toHaveFocus();
	});

	it("T-12: an arrow key goes from the table back to its cells after the focused one is gone", async () => {
		const { container, user } = await setupTracker();
		act(() => cellButton(container, NOW, ROW.stretch).focus());
		scrollAhead(container, ROW.stretch);
		// The app moves the lost focus here (utils/focus.ts)
		act(() => screen.getByRole("region", { name: "Tracker table" }).focus());
		await user.keyboard("{ArrowRight}");
		expect(globalThis.document.activeElement).toHaveAccessibleName(/^stretch, /);
	});

	it("T-2: after midnight the days stay in place while a cell is clicked, and move when the user comes back", async () => {
		const { container } = await setupTracker();
		const dates = () =>
			[...container.querySelectorAll(".entry")].map((cell) => cell.id.slice(13, 23)).sort();
		const before = dates();
		vi.setSystemTime(new Date(2026, 11, 11, 7));
		const clicked = cellButton(container, NOW, ROW.squats);
		act(() => clicked.focus());
		expect(dates()).toEqual(before);

		act(() => globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange")));
		expect(dates()).not.toEqual(before);
		expect(cellButton(container, NOW, ROW.squats).id).toContain("2026-12-11");
		expect(clicked).toHaveFocus();
	});

	it("A-7: Tab reaches the table itself when every target is hidden", async () => {
		await setupTracker([], [SQUATS]);
		const table = screen.getByRole("region", { name: "Tracker table" });
		expect(table).toHaveAttribute("tabindex", "-1");
		const targets = [{ ...SQUATS, hidden: true }];
		await act(() =>
			withProtocol(PROTOCOL_ID, { name: "Mine", sources: [], targets }, { current: true })
		);
		await waitFor(() => expect(table).toHaveAttribute("tabindex", "0"));
		expect(screen.queryByRole("grid")).toBeNull();
	});

	it("T-12: assistive technology gets a grid with a row per target", async () => {
		await setupTracker();
		const rows = within(screen.getByRole("grid", { name: "Entries by day" })).getAllByRole("row");
		expect(rows).toHaveLength(5);
		const cells = rows[1].getAttribute("aria-owns").split(" ");
		expect(cells).toHaveLength(5);
		for (const id of cells) {
			const cell = globalThis.document.getElementById(id);
			expect(cell).toHaveAttribute("role", "gridcell");
			expect(within(cell).getByRole("button")).toHaveAccessibleName(/^stretch, /);
		}
	});

	it("T-4: rows are the visible targets in protocol order, icon and name", async () => {
		// The protocol lists squats, secret (hidden), stretch, yoga, plain, twins
		const { container } = await setupTracker([[NOW, SECRET.id, { notes: "of a hidden target" }]]);

		const side = container.querySelector(".tracker-column--side");
		const headers = [...side.querySelectorAll(".tracker-column__cell")];
		expect(headers.map((h) => h.textContent)).toEqual([
			"squats",
			"stretch",
			"yoga",
			"plain",
			"twins",
		]);
		for (const header of headers)
			expect(within(header).getByRole("presentation")).toHaveAttribute("alt", "");
		expect(screen.queryByText("secret")).toBeNull();

		// Every day has one cell per visible target
		expect(
			container.querySelector(".tracker-column--today").querySelectorAll(".tracker-column__cell")
		).toHaveLength(5);
		expect(container.textContent).not.toContain("of a hidden target");
	});
});

describe("Tracker cells: level", () => {
	it("T-6: planned and done levels differ; no level shows neither", async () => {
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { level: entryLevel({ intensity: 2, recovery: 1, done: true }) }],
			[NOW, STRETCH.id, { level: entryLevel({ intensity: 2, recovery: 1, done: false }) }],
			[PAST, TWINS.id, { level: entryLevel({ intensity: 1, recovery: 0, done: true }) }],
			[FUTURE, TWINS.id, { level: entryLevel({ intensity: 1, recovery: 0, done: false }) }],
		]);

		expect(attrOf(cellWrapper(container, NOW, ROW.squats), "data-level")).toBe("done");
		expect(attrOf(cellWrapper(container, NOW, ROW.stretch), "data-level")).toBe("planned");
		expect(attrOf(cellWrapper(container, PAST, ROW.twins), "data-level")).toBe("done");
		expect(attrOf(cellWrapper(container, FUTURE, ROW.twins), "data-level")).toBe("planned");
		expect(attrOf(cellWrapper(container, NOW, ROW.yoga), "data-level")).toBeNull();
	});

	it("T-6: the cell marks the level's intensity", async () => {
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { level: entryLevel({ intensity: 1, recovery: 0, done: true }) }],
			[NOW, STRETCH.id, { level: entryLevel({ intensity: 3, recovery: 0, done: true }) }],
			[NOW, YOGA.id, { level: entryLevel({ intensity: 1, recovery: 0, done: true }) }],
		]);

		// The contract marker: data-intensity holds the entry's snapshot intensity
		const intensityOf = (row) => attrOf(cellWrapper(container, NOW, row), "data-intensity");
		expect(intensityOf(ROW.squats)).toBe("1");
		expect(intensityOf(ROW.stretch)).toBe("3");
		expect(intensityOf(ROW.yoga)).toBe("1");
		// A cell without a level has no intensity
		expect(intensityOf(ROW.plain)).toBeNull();
	});
});

describe("Tracker cells: text", () => {
	it("T-8: a cell shows one text line per line; logs and plans differ", async () => {
		const { container } = await setupTracker([
			[
				NOW,
				SQUATS.id,
				{
					details: [
						line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 }),
						line({ "m-sets": 4, "m-reps": 8, "m-kg": 25 }, false),
					],
				},
			],
		]);

		const shown = lines(cellWrapper(container, NOW, ROW.squats));
		expect(shown.map((l) => l.textContent)).toEqual(["3-10-20", "4-8-25"]);
		expect(shown.map((l) => l.getAttribute("data-line"))).toEqual(["log", "plan"]);
	});

	it("T-8: checkboxes show as Y or N", async () => {
		const { container } = await setupTracker([
			[
				NOW,
				STRETCH.id,
				{
					details: [line({ "m-mins": 5, "m-warm": true }), line({ "m-mins": 10, "m-warm": false })],
				},
			],
		]);
		const shown = lines(cellWrapper(container, NOW, ROW.stretch));
		expect(shown.map((l) => l.textContent)).toEqual(["5-Y", "10-N"]);
	});

	it("T-8: a value the line doesn't have shows as ?", async () => {
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { details: [line({ "m-sets": 3, "m-kg": 20 }), line({})] }],
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5 })] }],
		]);
		expect(lines(cellWrapper(container, NOW, ROW.squats)).map((l) => l.textContent)).toEqual([
			"3-?-20",
			"?-?-?",
		]);
		expect(lines(cellWrapper(container, NOW, ROW.stretch)).map((l) => l.textContent)).toEqual([
			"5-?",
		]);
	});

	it("T-8: at most 3 lines show, then an ellipsis", async () => {
		const five = [1, 2, 3, 4, 5].map((n) =>
			line({ "m-sets": n, "m-reps": 10, "m-kg": 20 }, n % 2 === 1)
		);
		const three = five.slice(0, 3);
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { details: five }],
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5, "m-warm": true })] }],
			[NOW, YOGA.id, { notes: "no lines at all" }],
			[PAST, SQUATS.id, { details: three }],
		]);

		const many = cellWrapper(container, NOW, ROW.squats);
		expect(lines(many).map((l) => l.textContent)).toEqual(["1-10-20", "2-10-20", "3-10-20"]);
		expect(lines(many).map((l) => l.getAttribute("data-line"))).toEqual(["log", "plan", "log"]);
		expect(within(many).getByText("…")).toBeVisible();

		// Exactly 3 lines: no ellipsis
		const exact = cellWrapper(container, PAST, ROW.squats);
		expect(lines(exact)).toHaveLength(3);
		expect(within(exact).queryByText("…")).toBeNull();
	});

	it("T-8: an entry with no lines shows no text", async () => {
		const { container } = await setupTracker([
			[
				NOW,
				YOGA.id,
				{
					level: entryLevel({ intensity: 1, recovery: 0, done: true }),
					notes: "kept out of the cell",
				},
			],
			[NOW, SQUATS.id, { details: [line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 })] }],
		]);
		const empty = cellWrapper(container, NOW, ROW.yoga);
		expect(attrOf(empty, "data-level")).toBe("done"); // the entry is there
		expect(lines(empty)).toHaveLength(0);
		expect(cellButton(container, NOW, ROW.yoga)).toHaveAccessibleName(
			"yoga, Thu Dec 10 2026, done level, intensity 1, note"
		);
		// ... and a cell with a line does show text
		expect(lines(cellWrapper(container, NOW, ROW.squats))).toHaveLength(1);
	});
});

describe("Tracker cells: details and level are independent", () => {
	it("T-6, T-8: a line's style comes from the line, the cell's from the level", async () => {
		const { container } = await setupTracker([
			[
				NOW,
				SQUATS.id,
				{
					details: [line({ "m-sets": 3, "m-reps": 10, "m-kg": 20 })],
					level: entryLevel({ done: false }),
				},
			],
			[
				NOW,
				STRETCH.id,
				{
					details: [line({ "m-mins": 5, "m-warm": true }, false)],
					level: entryLevel({ done: true }),
				},
			],
		]);

		const logUnderPlan = cellWrapper(container, NOW, ROW.squats);
		expect(attrOf(logUnderPlan, "data-level")).toBe("planned");
		expect(lines(logUnderPlan).map((l) => l.getAttribute("data-line"))).toEqual(["log"]);

		const planUnderDone = cellWrapper(container, NOW, ROW.stretch);
		expect(attrOf(planUnderDone, "data-level")).toBe("done");
		expect(lines(planUnderDone).map((l) => l.getAttribute("data-line"))).toEqual(["plan"]);
	});
});

describe("Tracker at midnight", () => {
	fixToday({ also: ["setInterval", "clearInterval"] });

	it("T-2: the next day becomes today within a minute", async () => {
		const { container } = await setupTracker();
		const marked = () => container.querySelector(".tracker-column--today .entry").id;
		expect(marked()).toContain("2026-12-10");
		vi.setSystemTime(new Date(2026, 11, 11, 0, 0, 1));
		act(() => vi.advanceTimersByTime(60_000));
		expect(marked()).toContain("2026-12-11");
	});
});
