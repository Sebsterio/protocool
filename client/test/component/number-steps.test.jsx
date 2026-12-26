// The step buttons for number boxes (spec: tracker.md, M-31). The bar's height and real taps: test/e2e/quick-bar.spec.js.
import { saveAppearance } from "@/data/appearance.ts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	FUTURE,
	MEDIUM_LEVEL,
	NOW,
	PAST,
	ROW,
	SQUATS,
	cellButton,
	entryRecords,
	fixToday,
	line,
	openCell,
	settleIo,
	setupTracker,
	stored,
} from "./entry-support.js";

fixToday();
beforeEach(() => {
	saveAppearance({ cellHeight: 3 });
	// Each look at the clock comes a second after the last one, so that no press comes too soon to count
	let now = 0;
	vi.spyOn(performance, "now").mockImplementation(() => (now += 1000));
});
afterEach(() => vi.restoreAllMocks());

const LINE = line({ "m-sets": 3, "m-reps": 10, "m-kg": 998 });
const rows = () => screen.queryAllByRole("group", { name: /^Change / });
const step = (name) => screen.getByRole("button", { name });
const openLines = async (details = [LINE, LINE]) => {
	const tracker = await setupTracker([[PAST, SQUATS.id, { details, level: MEDIUM_LEVEL }]]);
	const dialog = await openCell(tracker.user, tracker.container, PAST, ROW.squats);
	const box = (index, name) =>
		within(within(dialog).getAllByRole("listitem")[index]).getByRole("spinbutton", { name });
	return { ...tracker, dialog, box };
};
const tap = (user, target) => user.pointer([{ keys: "[TouchA]", target }]);

describe("The step buttons for numbers", () => {
	it("M-31: one row shows, for the box tapped last, and changes only its number", async () => {
		const { user, box } = await openLines();
		expect(rows()).toHaveLength(0);
		await user.click(box(0, "reps"));
		expect(rows()).toHaveLength(1);
		await user.click(step("+5 reps"));
		await user.click(step("+1 reps"));
		await user.click(step("−1 reps"));
		await user.click(step("−5 reps"));
		await user.click(step("−1 reps"));
		expect(box(0, "reps")).toHaveValue("9");
		expect(box(0, "reps")).toHaveFocus();

		await user.click(box(1, "sets"));
		await waitFor(() => expect(rows()).toHaveLength(1));
		await user.click(step("+1 sets"));
		expect(box(1, "sets")).toHaveValue("4");
		expect(box(0, "sets")).toHaveValue("3");
		await waitFor(
			async () =>
				expect((await stored(PAST, SQUATS.id)).details.map(({ values }) => values)).toEqual([
					{ ...LINE.values, "m-reps": 9 },
					{ ...LINE.values, "m-sets": 4 },
				]),
			{ timeout: 3000 }
		);
	});

	it("M-31, M-4: the buttons stop at the limits, and an empty box counts as 0", async () => {
		const { user, box } = await openLines();
		await user.click(box(0, "kg"));
		await user.click(step("+5 kg"));
		expect(box(0, "kg")).toHaveValue("999");
		await user.clear(box(0, "kg"));
		await user.click(step("−1 kg"));
		expect(box(0, "kg")).toHaveValue("0");
		await user.clear(box(0, "kg"));
		await user.click(step("+5 kg"));
		expect(box(0, "kg")).toHaveValue("5");
	});

	it("M-31, P-27: a large number has steps of 10, 100 and 1000, up to 99,999, and the keys change it by 10", async () => {
		const steps = { id: "m-steps", label: "steps", type: "large-number", default: 500 };
		const walk = { ...SQUATS, metrics: [steps] };
		const { container, user } = await setupTracker(
			[[PAST, SQUATS.id, { details: [line({ "m-steps": 98_500 })] }]],
			[walk]
		);
		const dialog = await openCell(user, container, PAST, ROW.squats);
		const box = within(dialog).getByRole("spinbutton", { name: "steps" });
		await user.click(box);
		expect(
			within(rows()[0])
				.getAllByRole("button")
				.map((b) => b.textContent)
		).toEqual(["−1000", "−100", "−10", "+10", "+100", "+1000"]);
		await user.click(step("+1000 steps"));
		await user.click(step("+100 steps"));
		await user.keyboard("{ArrowUp}");
		expect(box).toHaveValue("99610");
		await user.click(step("+1000 steps"));
		expect(box).toHaveValue("99999");
		await waitFor(
			async () =>
				expect((await stored(PAST, SQUATS.id)).details[0].values).toEqual({ "m-steps": 99_999 }),
			{ timeout: 3000 }
		);
	});

	it("M-31, P-27: a number box keeps a value from when its metric was a large number, until it is edited", async () => {
		const { user, box } = await openLines([line({ "m-sets": 3, "m-reps": 10, "m-kg": 12_000 })]);
		expect(box(0, "kg")).toHaveValue("12000");
		// Its box has room for the five digits, as a large number's
		expect(box(0, "kg").closest(".input")).not.toHaveClass("input--narrow");
		expect(box(0, "reps").closest(".input")).toHaveClass("input--narrow");
		await user.click(box(0, "kg"));
		await user.click(step("−1 kg"));
		expect(box(0, "kg")).toHaveValue("999");
	});

	// The browser opens the on-screen keyboard when a tap gives a box the focus. On an iPhone, only its own focus does
	it("M-31: the first tap doesn't focus the box, the second leaves that to the browser, and the next box starts anew", async () => {
		const { user, box } = await openLines();
		const reps = box(0, "reps");
		await tap(user, reps);
		expect(rows()).toHaveLength(1);
		expect(reps).not.toHaveFocus();
		await tap(user, step("+1 reps"));
		expect(reps).toHaveValue("11");
		expect(reps).not.toHaveFocus();
		// Without the browser's part, nothing gives the box the focus
		fireEvent.pointerDown(reps, { pointerType: "touch" });
		expect(fireEvent.mouseDown(reps)).toBe(true); // not prevented
		fireEvent.click(reps);
		expect(reps).not.toHaveFocus();
		await tap(user, reps);
		expect(reps).toHaveFocus();
		expect(rows()).toHaveLength(1);
		await tap(user, step("+1 reps"));
		expect(reps).toHaveFocus(); // the keyboard stays

		await tap(user, box(0, "sets"));
		expect(reps).not.toHaveFocus();
		expect(box(0, "sets")).not.toHaveFocus();
		expect(step("+1 sets")).toBeVisible();
	});

	it("M-31: a tap on a box's label counts as the first tap, and the next one as the second", async () => {
		const { user, box } = await openLines([LINE]);
		const label = screen.getAllByText("reps", { selector: "label" })[0];
		await tap(user, label);
		expect(step("+1 reps")).toBeVisible();
		expect(box(0, "reps")).not.toHaveFocus();
		await tap(user, label);
		expect(box(0, "reps")).toHaveFocus();
	});

	it("M-31: a tap beside a box is no first tap, and nothing but the box can have the focus afterwards", async () => {
		const { user, box } = await openLines([LINE]);
		const around = box(0, "reps").parentElement;
		await tap(user, around);
		expect(rows()).toHaveLength(0);
		await tap(user, box(0, "reps"));
		expect(around).toHaveFocus();
		await tap(user, box(0, "reps"));
		expect(box(0, "reps")).toHaveFocus();
		expect(around).not.toHaveAttribute("tabindex");
	});

	it("M-31: a finger just beside the box, whose tap the browser gives to the box, counts as one on it", async () => {
		const { box } = await openLines([LINE]);
		const reps = box(0, "reps");
		// Whether the browser may focus the box
		const press = () => {
			fireEvent.pointerDown(reps.parentElement, { pointerType: "touch" });
			const isLeft = fireEvent.mouseDown(reps);
			fireEvent.click(reps);
			return isLeft;
		};
		expect(press()).toBe(false);
		expect(rows()).toHaveLength(1);
		expect(reps).not.toHaveFocus();
		expect(press()).toBe(true);
	});

	describe("with the on-screen keyboard", () => {
		/** What the keyboard leaves of a page that is 800 px high. */
		const show = (height, scale = 1) => {
			vi.spyOn(globalThis.document.documentElement, "clientHeight", "get").mockReturnValue(800);
			const view = Object.assign(new EventTarget(), { height, scale, offsetTop: 0 });
			vi.stubGlobal("visualViewport", view);
		};
		afterEach(() => vi.unstubAllGlobals());

		it("M-31, #474: while it is open, one tap moves on to another box, by the browser's own focus", async () => {
			const { user, dialog, box } = await openLines();
			await tap(user, box(0, "reps"));
			await tap(user, box(0, "reps"));
			show(450);
			fireEvent.pointerDown(box(1, "kg"), { pointerType: "touch" });
			expect(fireEvent.mouseDown(box(1, "kg"))).toBe(true); // not prevented
			await tap(user, box(1, "kg"));
			expect(box(1, "kg")).toHaveFocus();
			await waitFor(() => expect(rows()).toHaveLength(1));
			expect(step("+1 kg")).toBeVisible();
			// Also from the notes, and by a label, which must not take the focus from them before its click
			const notes = within(dialog).getByRole("textbox", { name: "Notes" });
			await tap(user, notes);
			const label = screen.getAllByText("sets", { selector: "label" })[0];
			fireEvent.pointerDown(label, { pointerType: "touch" });
			expect(fireEvent.mouseDown(label)).toBe(false);
			expect(notes).toHaveFocus();
			await tap(user, label);
			expect(box(0, "sets")).toHaveFocus();
			fireEvent.pointerDown(label, { pointerType: "touch" });
			expect(fireEvent.mouseDown(label)).toBe(false); // nor from its own box
		});

		it("A-34, Q-9: Enter in the quick bar's last box goes to Done, or to the tick, and saves nothing", async () => {
			const { container, user } = await setupTracker();
			const openLine = async (offset, name) => {
				await user.click(cellButton(container, offset, ROW.squats));
				await settleIo();
				await user.click(screen.getByRole("button", { name }));
				await user.click(screen.getByRole("spinbutton", { name: "kg" }));
				show(450);
				await user.keyboard("{Enter}");
			};
			await openLine(NOW, "Log/Plan");
			expect(screen.getByRole("checkbox", { name: "Done" })).toHaveFocus();
			await openLine(FUTURE, "Plan"); // Done is disabled there
			expect(screen.getByRole("button", { name: "Save line" })).toHaveFocus();
			await settleIo();
			expect(await entryRecords()).toHaveLength(0);
		});

		it.each([
			["closed with Android's Back", 800, 1],
			["closed, with the page zoomed in", 400, 2],
			["closed, with the browser's bar in sight", 740, 1],
		])(
			"M-31, #474: when it is %s, the first tap only shows the buttons",
			async (_name, height, scale) => {
				const { user, box } = await openLines();
				await tap(user, box(0, "reps"));
				await tap(user, box(0, "reps"));
				show(height, scale);
				await tap(user, box(0, "sets"));
				expect(step("+1 sets")).toBeVisible();
				expect(box(0, "sets")).not.toHaveFocus();
				expect(box(0, "reps")).not.toHaveFocus();
			}
		);
	});

	it("M-31: after the first tap a physical keyboard types in the box, and leaving takes the row away", async () => {
		const { user, box } = await openLines([LINE]);
		await tap(user, box(0, "reps"));
		await user.keyboard("2");
		expect(box(0, "reps")).toHaveValue("102");
		await tap(user, box(0, "sets"));
		await user.keyboard("{ArrowUp}");
		expect(box(0, "sets")).toHaveValue("4");
		await tap(user, box(0, "kg"));
		await tap(user, screen.getByRole("textbox", { name: "Notes" }));
		await waitFor(() => expect(rows()).toHaveLength(0));
	});

	it("M-31: a physical keyboard types at once, and leaving takes the row away", async () => {
		const { user, box } = await openLines([LINE]);
		await user.click(box(0, "reps"));
		await user.keyboard("2");
		expect(box(0, "reps")).toHaveValue("102");
		await user.click(box(0, "kg"));
		await user.tab(); // Done
		await waitFor(() => expect(rows()).toHaveLength(0));
		await user.tab({ shift: true });
		expect(rows()).toHaveLength(1);
		await user.click(step("+1 kg"));
		expect(box(0, "kg")).toHaveValue("999");
		expect(rows()).toHaveLength(1);
		expect(screen.getByText("kg 999")).toHaveAttribute("aria-live", "polite");
		await user.clear(box(0, "kg"));
		expect(screen.queryByText(/^kg \d/)).toBeNull(); // only what a button made
	});

	it("#390: a click that no pointer made, as from a screen reader, opens the keyboard at once", async () => {
		const { user, box } = await openLines([LINE]);
		await tap(user, box(0, "kg"));
		await tap(user, step("−1 kg")); // an earlier finger's press doesn't count for it
		fireEvent.click(box(0, "reps"));
		expect(box(0, "reps")).toHaveFocus();
	});

	it("M-31: the row stays until a press elsewhere has ended, so that nothing moves under it", async () => {
		const { user, dialog, box } = await openLines([LINE]);
		await user.click(box(0, "reps"));
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		fireEvent.mouseDown(notes);
		notes.focus();
		expect(rows()).toHaveLength(1);
		fireEvent.mouseUp(notes);
		await waitFor(() => expect(rows()).toHaveLength(0));
	});

	it("M-31: the second tap of a double tap presses no button", async () => {
		const { user, box } = await openLines([LINE]);
		performance.now.mockReturnValue(1e6);
		await user.click(box(0, "reps"));
		await user.click(step("+5 reps"));
		expect(box(0, "reps")).toHaveValue("10");
	});

	it("A-34: Enter goes to the line's Done, and from the last box of the modal to its Done button", async () => {
		const { user, dialog, box } = await openLines([LINE]);
		const doneButton = within(dialog).getByRole("button", { name: "Done" });
		await user.click(box(0, "reps"));
		await user.keyboard("{Enter}");
		expect(box(0, "kg")).toHaveFocus();
		await user.keyboard("{Enter}");
		const doneBox = within(dialog).getByRole("checkbox", { name: "Done" });
		expect(doneBox).toHaveFocus();
		expect(doneBox).toBeChecked(); // as it was
		await waitFor(() => expect(rows()).toHaveLength(0));

		await user.click(within(dialog).getByRole("button", { name: /^Custom/ }));
		await user.click(within(dialog).getByRole("spinbutton", { name: "Intensity" }));
		await user.keyboard("{Enter}");
		expect(within(dialog).getByRole("spinbutton", { name: "Recovery" })).toHaveFocus();
		await user.keyboard("{Enter>3/}"); // held down
		expect(doneButton).toHaveFocus();
		expect(dialog).toBeVisible();
	});

	it("A-34: Enter in the notes starts a new line", async () => {
		const { user, dialog } = await openLines([LINE]);
		const notes = within(dialog).getByRole("textbox", { name: "Notes" });
		await user.type(notes, "Slow{Enter}steady");
		expect(notes).toHaveValue("Slow\nsteady");
	});

	it("M-31, Q-9: the quick bar's new line has the buttons", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, NOW, ROW.squats));
		await settleIo();
		await user.click(screen.getByRole("button", { name: "Log/Plan" }));
		await user.click(screen.getByRole("spinbutton", { name: "reps" }));
		await user.click(step("+5 reps"));
		await user.click(screen.getByRole("button", { name: "Save line" }));
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).details[0].values["m-reps"]).toBe(15)
		);
	});
});
