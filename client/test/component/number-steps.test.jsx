// The step buttons for number boxes (spec: tracker.md, M-31). The bar's height and real taps: test/e2e/quick-bar.spec.js.
import { saveAppearance } from "@/data/appearance.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	MEDIUM_LEVEL,
	NOW,
	PAST,
	ROW,
	SQUATS,
	cellButton,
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

	it("M-31: the first tap opens no keyboard, the second does, and the next box starts anew", async () => {
		const { user, box } = await openLines();
		await tap(user, box(0, "reps"));
		expect(box(0, "reps")).toHaveAttribute("inputmode", "none");
		await tap(user, step("+1 reps"));
		expect(box(0, "reps")).toHaveValue("11");
		await tap(user, box(0, "reps"));
		expect(box(0, "reps")).toHaveAttribute("inputmode", "numeric");
		expect(box(0, "reps")).toHaveFocus();
		expect(rows()).toHaveLength(1);
		await tap(user, box(0, "sets"));
		expect(box(0, "sets")).toHaveAttribute("inputmode", "none");
		expect(box(0, "reps")).toHaveAttribute("inputmode", "none");
	});

	it("M-31: a tap on a box's label counts as the first tap", async () => {
		const { user, box } = await openLines([LINE]);
		await tap(user, screen.getAllByText("reps", { selector: "label" })[0]);
		expect(box(0, "reps")).toHaveFocus();
		expect(box(0, "reps")).toHaveAttribute("inputmode", "none");
	});

	it("M-31: the second tap focuses a new element, which Safari on iOS needs to open the keyboard", async () => {
		const { user, box } = await openLines();
		await tap(user, box(0, "reps"));
		await user.keyboard("{Backspace}.");
		const first = box(0, "reps");
		first.setSelectionRange(1, 1);
		// With the mode that opens the keyboard, from the moment it gets the focus
		const modes = [];
		const onFocusIn = ({ target }) => modes.push([target === first, target.inputMode]);
		first.ownerDocument.addEventListener("focusin", onFocusIn);
		fireEvent.pointerDown(first, { pointerType: "touch" });
		fireEvent.click(first);
		first.ownerDocument.removeEventListener("focusin", onFocusIn);
		expect(modes).toEqual([[false, "numeric"]]);
		expect(box(0, "reps")).toHaveFocus();
		// What was typed and the caret stay
		expect(box(0, "reps")).toHaveValue("1.");
		expect(box(0, "reps").selectionStart).toBe(1);
		expect(rows()).toHaveLength(1);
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
		act(() => box(0, "reps").focus());
		expect(box(0, "reps")).toHaveAttribute("inputmode", "none");
		fireEvent.click(box(0, "reps"));
		expect(box(0, "reps")).toHaveAttribute("inputmode", "numeric");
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

	it("M-31, M-15: the Custom level's boxes have the buttons too, up to their own limits", async () => {
		const { user, dialog } = await openLines([]);
		await user.click(within(dialog).getByRole("button", { name: /^Custom/ }));
		const intensity = within(dialog).getByRole("spinbutton", { name: "Intensity" });
		await user.click(intensity);
		await user.click(step("+5 Intensity"));
		await user.click(step("+5 Intensity"));
		expect(intensity).toHaveValue("10");
		await user.click(within(dialog).getByRole("button", { name: "Discard custom level" }));
		await waitFor(() => expect(rows()).toHaveLength(0));
	});

	it("M-31, Q-9: the quick bar's new line has the buttons", async () => {
		const { container, user } = await setupTracker();
		await user.click(cellButton(container, NOW, ROW.squats));
		await settleIo();
		await user.click(screen.getByRole("button", { name: "Log/Plan" }));
		await user.click(screen.getByRole("spinbutton", { name: "reps" }));
		await user.click(step("+5 reps"));
		await user.click(screen.getByRole("button", { name: "OK" }));
		await waitFor(async () =>
			expect((await stored(NOW, SQUATS.id)).details[0].values["m-reps"]).toBe(15)
		);
	});
});
