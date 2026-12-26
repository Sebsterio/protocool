// The tracker's rows and cells (spec: tracker.md, T-4, T-6, T-8). Written before the code (#160); #162 built the cell
// display.
import { saveAppearance } from "@/data/appearance.ts";
import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	NOW,
	PAST,
	PLAIN,
	PROTOCOL_ID,
	ROW,
	SECRET,
	SQUATS,
	SQUATS_LINE,
	STRETCH,
	TWINS,
	YOGA,
	cellButton,
	cellWrapper,
	entryLevel,
	findEdit,
	fixToday,
	line,
	scrollAhead,
	setupTracker,
} from "./entry-support.js";
import { withProtocol } from "./seed.js";

fixToday();
// The tallest cells, so that every line that can show does (A-20)
beforeEach(() => saveAppearance({ cellHeight: 3 }));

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
			act(() => screen.getByRole("button", { name: "Hide target names" }).focus());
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
			const edit = await findEdit();
			for (let i = 0; i < 9 && globalThis.document.activeElement !== edit; i++) await user.tab();
			expect(edit).toHaveFocus();
			await user.keyboard(key);
			await screen.findByRole("heading", { name: "Add entry" });
			await user.keyboard("{Escape}");
			expect(cell).toHaveFocus();
		}
	);

	it("T-12: Tab stops once at the row headers and once at the cells, and returns to the last one", async () => {
		const { container, user } = await setupTracker();
		const toggle = screen.getByRole("button", { name: "Hide target names" });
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
		saveAppearance({ trackerSkin: "classic" }); // scrollAhead counts its columns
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
			[...container.querySelectorAll(".pill")].map((cell) => cell.id.slice(13, 23)).sort();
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
		expect(shown.map((l) => l.textContent)).toEqual(["3·10·20", "4·8·25"]);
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
		expect(shown.map((l) => l.textContent)).toEqual(["5·Y", "10·N"]);
	});

	it("T-8: a value the line doesn't have shows as ?", async () => {
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { details: [line({ "m-sets": 3, "m-kg": 20 }), line({})] }],
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5 })] }],
		]);
		expect(lines(cellWrapper(container, NOW, ROW.squats)).map((l) => l.textContent)).toEqual([
			"3·?·20",
			"?·?·?",
		]);
		expect(lines(cellWrapper(container, NOW, ROW.stretch)).map((l) => l.textContent)).toEqual([
			"5·?",
		]);
	});

	it.each([
		[1, ["1·10·20"], "+4", "+2"],
		[2, ["1·10·20", "2·10·20"], "+3", "+1"],
		[3, ["1·10·20", "2·10·20", "3·10·20"], "+2", null],
	])(
		"T-8, A-20: at cell height %i the first lines show, then how many are hidden",
		async (cellHeight, shown, hiddenOfFive, hiddenOfThree) => {
			saveAppearance({ cellHeight });
			const five = [1, 2, 3, 4, 5].map((n) =>
				line({ "m-sets": n, "m-reps": 10, "m-kg": 20 }, n % 2 === 1)
			);
			const { container } = await setupTracker([
				[NOW, SQUATS.id, { details: five }],
				[PAST, SQUATS.id, { details: five.slice(0, 3) }],
				[NOW, STRETCH.id, { details: [line({ "m-mins": 5, "m-warm": true })] }],
			]);

			const many = cellWrapper(container, NOW, ROW.squats);
			expect(lines(many).map((l) => l.textContent)).toEqual(shown);
			expect(lines(many).map((l) => l.getAttribute("data-line"))).toEqual(
				["log", "plan", "log"].slice(0, cellHeight)
			);
			const signOf = (wrapper) => wrapper.querySelector(".pill__more")?.textContent ?? null;
			expect(signOf(many)).toBe(hiddenOfFive);
			expect(signOf(cellWrapper(container, PAST, ROW.squats))).toBe(hiddenOfThree);
			expect(signOf(cellWrapper(container, NOW, ROW.stretch))).toBeNull();
			// The name doesn't depend on the height (T-10)
			expect(cellButton(container, NOW, ROW.squats)).toHaveAccessibleName(
				"squats, Thu Dec 10 2026, today, log 1·10·20, plan 2·10·20, log 3·10·20, 2 more lines"
			);
		}
	);

	it("T-13: an entry with a note shows a speech bubble, also when it has nothing else", async () => {
		const { container } = await setupTracker([
			[NOW, YOGA.id, { notes: "only a note" }],
			[NOW, SQUATS.id, { details: [line({ "m-sets": 3 })] }],
		]);
		const hasSign = (row) => !!cellWrapper(container, NOW, row).querySelector(".pill__note");
		expect(hasSign(ROW.yoga)).toBe(true);
		expect(hasSign(ROW.squats)).toBe(false);
		expect(hasSign(ROW.plain)).toBe(false);
	});

	it("T-10, #423: a cell's name says that a tail shades it, and that its day is today", async () => {
		const { container } = await setupTracker([
			[PAST, SQUATS.id, { level: entryLevel({ intensity: 3, recovery: 2, done: true }) }],
			[NOW, STRETCH.id, { level: entryLevel({ intensity: 2, recovery: 1, done: false }) }],
		]);
		const nameOf = (date, row) => cellButton(container, date, row).textContent;
		expect(nameOf(NOW, ROW.squats)).toMatch(/2026, today, empty, recovering$/);
		expect(nameOf(FUTURE, ROW.squats)).toMatch(/2026, empty, recovering$/);
		expect(nameOf(FUTURE, ROW.stretch)).toMatch(/2026, empty, planned recovery$/);
		expect(nameOf(PAST, ROW.yoga)).toMatch(/2026, empty$/);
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
			"yoga, Thu Dec 10 2026, today, done level, intensity 1, note"
		);
		// ... and a cell with a line does show text
		expect(lines(cellWrapper(container, NOW, ROW.squats))).toHaveLength(1);
	});
});

describe("Tracker cells: the lines and the level", () => {
	it("T-6, T-8: a line's style comes from the line, the cell's from the level", async () => {
		const { container } = await setupTracker([
			[
				NOW,
				SQUATS.id,
				{
					details: [SQUATS_LINE, { ...SQUATS_LINE, done: false }],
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
		expect(lines(logUnderPlan).map((l) => l.getAttribute("data-line"))).toEqual(["log", "plan"]);

		const planUnderDone = cellWrapper(container, NOW, ROW.stretch);
		expect(attrOf(planUnderDone, "data-level")).toBe("done");
		expect(lines(planUnderDone).map((l) => l.getAttribute("data-line"))).toEqual(["plan"]);
	});

	it("M-32, T-6, T-7, T-23: a cell with only logs has a done level, and its tail is done", async () => {
		const planned = entryLevel({ intensity: 2, recovery: 1, done: false });
		const { container } = await setupTracker([
			[NOW, SQUATS.id, { details: [SQUATS_LINE], level: planned }],
			[NOW, STRETCH.id, { details: [line({ "m-mins": 5 })] }],
			[NOW, PLAIN.id, { details: [line({ "m-reps": 5 }, false)] }],
		]);
		const cell = (offset, row) => cellWrapper(container, offset, ROW[row]);
		expect(attrOf(cell(NOW, "squats"), "data-level")).toBe("done");
		expect(attrOf(cell(NOW, "squats"), "data-intensity")).toBe("2");
		expect(attrOf(cell(FUTURE, "squats"), "data-tail")).toBe("done");
		expect(attrOf(cell(NOW, "stretch"), "data-level")).toBe("done");
		expect(attrOf(cell(NOW, "stretch"), "data-intensity")).toBe("0");
		expect(attrOf(cell(NOW, "stretch"), "data-lines")).toBeFalsy();
		expect(attrOf(cell(NOW, "plain"), "data-level")).toBeFalsy();
		expect(attrOf(cell(NOW, "plain"), "data-lines")).toBe("planned");
	});
});

describe("Tracker at midnight", () => {
	fixToday({ also: ["setInterval", "clearInterval"] });

	it("T-2: the next day becomes today within a minute", async () => {
		const { container } = await setupTracker();
		const marked = () => container.querySelector(".tracker-column--today .pill").id;
		expect(marked()).toContain("2026-12-10");
		vi.setSystemTime(new Date(2026, 11, 11, 0, 0, 1));
		act(() => vi.advanceTimersByTime(60_000));
		expect(marked()).toContain("2026-12-11");
	});
});
