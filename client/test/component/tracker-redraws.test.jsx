// What the Tracker draws again (#153). With years of entries, drawing every cell on each change drops frames.
import { act, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { saveEntry } from "../unit/support/entries.ts";

import {
	SQUATS,
	YOGA,
	cellButton,
	dayDate,
	entryLevel,
	entryOf,
	fixToday,
	setupTracker,
} from "./entry-support.js";

// Each cell makes its name, and each day the tail of its cells, every time it is drawn
const drawn = vi.hoisted(() => ({ cells: new Set(), days: new Set() }));
vi.mock("@/containers/tracker/components/pill/pill.utils", async (importOriginal) => {
	const utils = await importOriginal();
	const cellName = (target, date, entry) => {
		drawn.cells.add(`${date} ${target.name}`);
		return utils.cellName(target, date, entry);
	};
	return { ...utils, cellName };
});
vi.mock("@/data/entry-utils", async (importOriginal) => {
	const utils = await importOriginal();
	const getRecoveryLevel = (date, ...rest) => {
		drawn.days.add(date);
		return utils.getRecoveryLevel(date, ...rest);
	};
	return { ...utils, getRecoveryLevel };
});

fixToday();

const forget = () => {
	drawn.cells.clear();
	drawn.days.clear();
};
beforeEach(forget);

it("#153: a changed entry draws only its own cell again", async () => {
	const { container } = await setupTracker([
		[-1, SQUATS.id, { notes: "before" }],
		[0, YOGA.id, { level: entryLevel() }],
	]);
	expect(drawn.cells.size).toBeGreaterThan(5);
	forget();
	const date = dayDate(-1);
	await act(() => saveEntry(date, SQUATS.id, entryOf(-1, SQUATS.id, { notes: undefined })));
	await waitFor(() => expect(cellButton(container, -1, 0)).toHaveAccessibleName(/empty$/));
	expect([...drawn.cells]).toEqual([`${date} squats`]);
});

it("#153: selecting a cell draws only the days it concerns again", async () => {
	const { container, user } = await setupTracker();
	expect(drawn.days.size).toBeGreaterThan(2);
	forget();
	await user.click(cellButton(container, -1, 0));
	await waitFor(() => expect(drawn.days).toContain(dayDate(-1)));
	// Today had the grid's Tab stop
	expect([...drawn.days].sort()).toEqual([dayDate(-1), dayDate(0)]);
});
