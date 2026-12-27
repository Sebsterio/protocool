// The Tracker page (route "/", the app's home once signed in or as a guest; main container: containers/tracker).
import { readAppearance, saveAppearance } from "@/data/appearance.ts";
import { db } from "@/data/db.ts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { getIconSet, loadIconSet } from "@/containers/icon-set";
import Tracker from "@/containers/tracker";
import { toLocalDate } from "@/utils/date";

import { LOADING_SET } from "@/assets/icons/target-icons";

import { getEntry, saveEntry } from "../unit/support/entries.ts";

import { pressEdit } from "./entry-support.js";
import { renderAt } from "./render.jsx";
import { startGuest } from "./seed.js";

const SHOULDERS_ROW = 6;
const today = () => toLocalDate(new Date());
const dayOffset = (offset) => {
	const date = new Date();
	date.setDate(date.getDate() + offset);
	return toLocalDate(date);
};

describe("Tracker page", () => {
	it("T-4: lists the current protocol's targets in the side column", async () => {
		await startGuest();
		await renderAt(Tracker, { url: "/" });

		for (const name of ["Cardio", "Shoulders", "Chest", "Back"]) {
			expect(await screen.findByText(name)).toBeVisible();
		}
	});

	it("T-4, A-13: the corner button expands and collapses the target column and saves the state", async () => {
		saveAppearance({ targetsExpanded: false });
		await startGuest();
		const { container } = await renderAt(Tracker, { url: "/" });
		await screen.findByText("Shoulders");
		const side = container.querySelector(".tracker-column--side");
		const expectExpanded = (expanded) => {
			expect(side.classList.contains("tracker-column--expanded")).toBe(expanded);
			for (const header of side.querySelectorAll(".tracker-target"))
				expect(header.classList.contains("tracker-target--expanded")).toBe(expanded);
			expect(readAppearance().targetsExpanded).toBe(expanded);
			expect(JSON.parse(localStorage.getItem("appearance")).targetsExpanded).toBe(expanded);
		};
		expectExpanded(false);

		const show = screen.getByRole("button", { name: "Show target names" });
		// Chevrons that point apart
		expect(show.querySelector("path")).toHaveAttribute("d", "M9 7l-5 5 5 5M15 7l5 5-5 5");
		await userEvent.click(show);
		expectExpanded(true);

		const hide = screen.getByRole("button", { name: "Hide target names" });
		// Chevrons that point at each other
		expect(hide.querySelector("path")).toHaveAttribute("d", "M4 7l5 5-5 5M20 7l-5 5 5 5");
		expect(hide).toHaveFocus();
		await userEvent.click(hide);
		expectExpanded(false);
	});

	it("T-4, A-20: only rows of 2 or 3 lines have room for a name on hover", async () => {
		saveAppearance({ targetsExpanded: false });
		await startGuest();
		const { container } = await renderAt(Tracker, { url: "/" });
		await screen.findByText("Shoulders");
		for (const [cellHeight, isIconOnly] of [
			[1, true],
			[2, false],
			[3, false],
		]) {
			act(() => saveAppearance({ cellHeight }));
			for (const header of container.querySelectorAll(".tracker-target"))
				expect(header.classList.contains("tracker-target--icon-only")).toBe(isIconOnly);
		}
	});

	it("A-26, A-32: the target icons follow the settings at once, and return", async () => {
		const chest = (iconStyle, targetIcons) =>
			getIconSet({ iconStyle, targetIcons }).get("chest").url;
		await loadIconSet({ iconStyle: "silhouette", targetIcons: "male" });
		await startGuest();
		const { container } = await renderAt(Tracker, { url: "/" });
		await screen.findByText("Chest");
		const urls = () =>
			[...container.querySelectorAll(".tracker-target img")].map((img) => img.getAttribute("src"));
		const male = urls();
		act(() => saveAppearance({ targetIcons: "female" }));
		// The choice loads its set, which nothing has loaded before
		expect(chest("silhouette", "female")).toBe(LOADING_SET.get("chest").url);
		await act(() => vi.dynamicImportSettled());
		expect(urls()).not.toContain(LOADING_SET.get("chest").url);
		const female = urls();
		expect(female).toHaveLength(male.length);
		expect(female).toContain(chest("silhouette", "female"));
		expect(female).not.toContain(chest("silhouette", "male"));
		act(() => saveAppearance({ iconStyle: "anatomic" }));
		await act(() => vi.dynamicImportSettled());
		expect(urls()).toContain(chest("anatomic", "female"));
		expect(urls()).not.toContain(LOADING_SET.get("chest").url);
		expect(urls()).not.toContain(chest("silhouette", "female"));
		act(() => saveAppearance({ iconStyle: "contour" }));
		await act(() => vi.dynamicImportSettled());
		expect(urls()).toContain(chest("contour", "female"));
		act(() => saveAppearance({ targetIcons: "male" }));
		await act(() => vi.dynamicImportSettled());
		expect(urls()).toContain(chest("contour", "male"));
		expect(urls()).not.toContain(chest("contour", "female"));
		act(() => saveAppearance({ iconStyle: "silhouette", targetIcons: "male" }));
		expect(urls()).toEqual(male);
	});

	it("T-23, A-24: the month and the Today button show only in the Vivid skin", async () => {
		// In the middle of a month: without a layout, the first column counts as the middle one
		vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 15, 12) });
		onTestFinished(() => void vi.useRealTimers());
		await startGuest();
		await renderAt(Tracker, { url: "/" });
		await screen.findByText("Shoulders");
		act(() => saveAppearance({ trackerSkin: "classic" }));
		expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
		act(() => saveAppearance({ trackerSkin: "vivid" }));
		expect(screen.getByRole("heading", { name: "December" })).toBeVisible();
		const button = screen.getByRole("button", { name: "Today" });
		await userEvent.click(button);
		expect(button).toHaveFocus();
		act(() => saveAppearance({ trackerSkin: "classic" }));
		expect(screen.queryByRole("heading", { name: "December" })).toBeNull();
	});

	it("T-2: renders exactly one column for today and no logged entries", async () => {
		await startGuest();
		const { container } = await renderAt(Tracker, { url: "/" });
		await screen.findByText("Shoulders");

		expect(container.querySelectorAll(".tracker-column--today")).toHaveLength(1);
		expect(container.querySelectorAll(".pill--activity")).toHaveLength(0);
	});

	it("T-5: opens the target editor in the modal when a target is clicked", async () => {
		await startGuest();
		await renderAt(Tracker, { url: "/" });

		await userEvent.click(await screen.findByText("Shoulders"));
		await act(() => vi.dynamicImportSettled());
		expect(await screen.findByRole("heading", { name: "Edit Target" })).toBeVisible();
		expect(screen.getByLabelText("name")).toHaveValue("Shoulders");
	});

	it("T-8: shows a logged entry in its day's cell and its values as a string", async () => {
		await startGuest();
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [
				{ values: { "shoulders-sets": 3, "shoulders-reps": 10, "shoulders-kg": 20 }, done: true },
			],
			level: { levelId: "shoulders-level-2", intensity: 2, recovery: 1, done: true },
		});
		const { container } = await renderAt(Tracker, { url: "/" });

		await waitFor(() => expect(container.querySelectorAll(".pill--activity")).toHaveLength(1));
		expect(container.querySelector('[data-line="log"]')).toHaveTextContent("3·10·20");
	});

	it("T-7: shows the recovery an entry leaves on the following days", async () => {
		await startGuest();
		await saveEntry(dayOffset(-1), "standard-shoulders", {
			date: dayOffset(-1),
			targetId: "standard-shoulders",
			details: [],
			level: { levelId: "shoulders-level-3", intensity: 3, recovery: 2, done: true },
		});
		const { container } = await renderAt(Tracker, { url: "/" });

		// Yesterday's entry with 2 days of recovery: the recovery shows today and tomorrow
		await waitFor(() => expect(container.querySelectorAll(".pill--recovery")).toHaveLength(2));
	});

	// Opens today's shoulders cell in the Entry modal
	const openShoulders = async (container) => {
		const cell = container
			.querySelectorAll(".tracker-column--today .tracker-column__cell")
			[SHOULDERS_ROW].querySelector(".pill");
		await pressEdit(userEvent, cell);
		await screen.findByRole("heading", { name: /entry$/ });
	};
	const notesBox = () => screen.getByRole("textbox", { name: "Notes" });

	it("M-22, M-30: an untouched new entry writes nothing", async () => {
		await startGuest();
		const { container } = await renderAt(Tracker, { url: "/" });
		await screen.findByText("Shoulders");

		await openShoulders(container);
		await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
		await waitFor(() => expect(globalThis.document.querySelector(".modal")).toBeNull());
		expect(await db.entries.count()).toBe(0);
	});

	it("M-21: a level left untouched keeps its snapshot, a planned state included", async () => {
		await startGuest();
		const level = { levelId: "shoulders-level-2", intensity: 2, recovery: 1, done: false };
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [],
			level,
			notes: "kept",
		});
		const { container } = await renderAt(Tracker, { url: "/" });
		await waitFor(() => expect(container.querySelectorAll(".pill--activity")).toHaveLength(1));

		await openShoulders(container);
		await userEvent.type(notesBox(), "!");
		await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));

		await waitFor(async () =>
			expect((await getEntry(today(), "standard-shoulders")).notes).toBe("kept!")
		);
		expect((await getEntry(today(), "standard-shoulders")).level).toEqual(level);
	});

	it("M-21: a metric added to the target later is not written to the entry by a level tap", async () => {
		await startGuest();
		// The entry was saved while the target had two metrics (sets, reps); the third (kg) was added afterwards
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [{ values: { "shoulders-sets": 3, "shoulders-reps": 10 }, done: true }],
			level: null,
		});
		const { container } = await renderAt(Tracker, { url: "/" });
		await waitFor(() => expect(container.querySelector(".pill__details")).not.toBeNull());

		await openShoulders(container);
		expect(screen.getByLabelText("kg")).toHaveValue("");
		await userEvent.click(screen.getByRole("button", { name: /^Medium Recovery:/ }));

		await waitFor(async () =>
			expect((await getEntry(today(), "standard-shoulders")).level?.levelId).toBe(
				"shoulders-level-2"
			)
		);
		expect((await getEntry(today(), "standard-shoulders")).details).toEqual([
			{ values: { "shoulders-sets": 3, "shoulders-reps": 10 }, done: true },
		]);
	});

	it("M-22: whitespace-only notes are dropped, and an entry left with nothing is removed", async () => {
		await startGuest();
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [],
			level: null,
			notes: "x",
		});
		const { container } = await renderAt(Tracker, { url: "/" });
		await openShoulders(container);
		const notes = notesBox();
		await userEvent.clear(notes);
		await userEvent.type(notes, "   ");
		await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));

		await waitFor(async () =>
			expect(await getEntry(today(), "standard-shoulders")).toBeUndefined()
		);
	});

	it("M-17, Q-12: Clear deletes an entry", async () => {
		await startGuest();
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [],
			level: { levelId: "shoulders-level-1", intensity: 1, recovery: 0, done: true },
		});
		const { container } = await renderAt(Tracker, { url: "/" });
		await waitFor(() => expect(container.querySelectorAll(".pill--activity")).toHaveLength(1));

		await userEvent.click(container.querySelector(".pill--activity"));
		await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
		await waitFor(() => expect(container.querySelectorAll(".pill--activity")).toHaveLength(0));
		expect(await getEntry(today(), "standard-shoulders")).toBeUndefined();
	});

	it("D-1, D-7: duplicates an entry to another day: pick the day", async () => {
		await startGuest();
		await saveEntry(today(), "standard-shoulders", {
			date: today(),
			targetId: "standard-shoulders",
			details: [
				{ values: { "shoulders-sets": 5, "shoulders-reps": 10, "shoulders-kg": 20 }, done: true },
			],
			level: { levelId: "shoulders-level-2", intensity: 2, recovery: 1, done: true },
		});
		const { container } = await renderAt(Tracker, { url: "/" });
		await waitFor(() => expect(container.querySelectorAll(".pill--activity")).toHaveLength(1));

		await pressEdit(userEvent, container.querySelector(".pill--activity"));
		const dialog = await screen.findByRole("dialog");
		await userEvent.click(within(dialog).getByRole("button", { name: "Duplicate" }));
		// The menu is gone and the cells wait for a pick
		await waitFor(() => expect(globalThis.document.querySelector(".modal")).toBeNull());
		expect(container.querySelectorAll(".pill--picking").length).toBeGreaterThan(0);

		// Yesterday's shoulders cell: the column before today's, same row
		const todayColumn = container.querySelector(".tracker-column--today");
		const yesterdayColumn = todayColumn.previousElementSibling;
		await userEvent.click(
			yesterdayColumn
				.querySelectorAll(".tracker-column__cell")
				[SHOULDERS_ROW].querySelector(".pill")
		);

		await waitFor(async () =>
			expect(
				(await getEntry(dayOffset(-1), "standard-shoulders"))?.details[0].values["shoulders-sets"]
			).toBe(5)
		);
	});
});

describe("Tracker table keyboard access (#115)", () => {
	it("A-7, T-12: the scrollable table is a named region, and Tab goes to a cell in it", async () => {
		await startGuest();
		await renderAt(Tracker, { url: "/" });

		const region = screen.getByRole("region", { name: "Tracker table" });
		expect(region).toHaveAttribute("tabindex", "-1");
		const cells = await within(region).findAllByRole("button", { name: /, empty$/ });
		expect(cells.filter((cell) => cell.tabIndex === 0)).toHaveLength(1);
	});
});
