// The Statistics page. The calculations: unit/statistics.utils.test.js.
import { db } from "@/data/db.ts";
import { deleteTargetFrom } from "@/data/protocol-edits.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { saveEntry } from "../unit/support/entries.ts";

import { renderApp } from "./render.jsx";
import { startGuest, target, withProtocol } from "./seed.js";

const P1 = "00000000-0000-4000-8000-0000000000d1";
const id = (n) => `00000000-0000-4000-8000-0000000000e${n}`;
const number = (name) => ({ id: name, label: name, type: "number", default: 1 });
const CHEST = target(id(1), "chest", { metrics: [number("reps"), number("kg")] });
const PLANK = target(id(2), "plank", { metrics: [], hidden: true });

const TODAY = "2026-12-23"; // a Wednesday
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
	await startGuest();
	await withProtocol(P1, { name: "Mine", targets: [CHEST, PLANK] }, { current: true });
	return () => vi.useRealTimers();
});

const log = (reps, kg, done = true) => ({ done, values: { reps, kg } });
const save = (date, details, { targetId = CHEST.id, recovery } = {}) =>
	saveEntry(date, targetId, {
		date,
		targetId,
		details,
		level: recovery === undefined ? null : { intensity: 2, recovery, done: true },
	});

const open = async () => {
	await renderApp("/statistics");
	await screen.findByRole("heading", { name: "Statistics" });
};
const section = (name) => screen.getByRole("region", { name });
const button = (name) => screen.getByRole("button", { name });

describe("Streak", () => {
	it("S-3: shows the current streak with its first day, the longest with its dates, and the calendar", async () => {
		for (const date of ["2025-12-29", "2025-12-30", "2025-12-31"]) await save(date, [log(1, 1)]);
		await save("2026-12-21", [log(1, 1)], { recovery: 1 });
		await open();
		const streak = section("Streak");
		expect(streak).toHaveTextContent("2days, since 21 Dec");
		expect(streak).toHaveTextContent("Longest: 3 days, 29 Dec 2025 to 31 Dec 2025");
		const days = within(streak).getAllByRole("img");
		expect(days).toHaveLength(35);
		expect(days.slice(-7).map((day) => day.getAttribute("aria-label"))).toEqual([
			"Mon 21 Dec: trained",
			"Tue 22 Dec: recovering",
			"Wed 23 Dec: neither, today",
			"Thu 24 Dec: not yet",
			"Fri 25 Dec: not yet",
			"Sat 26 Dec: not yet",
			"Sun 27 Dec: not yet",
		]);
	});

	it("S-3: without any training it shows 0 days, no first day and no longest streak", async () => {
		await open();
		expect(section("Streak")).toHaveTextContent("0days");
		expect(section("Streak")).not.toHaveTextContent(/since|Longest/);
	});
});

describe("Plans completed", () => {
	it("S-4: shows the 14 days' total, and a day's own share while it is picked", async () => {
		await save(TODAY, [log(1, 1), log(1, 1), log(1, 1, false)]);
		await save("2026-12-22", [log(1, 1, false)]);
		await open();
		const plans = section("Plans completed");
		expect(plans).toHaveTextContent("50%2 of 4 lines, last 14 days");
		expect(within(plans).getAllByRole("button")).toHaveLength(14);
		await userEvent.hover(button("Wed 23 Dec: 67%, 2 of 3 lines"));
		expect(plans).toHaveTextContent("67%2 of 3 lines, Wed 23 Dec");
		await userEvent.unhover(button("Wed 23 Dec: 67%, 2 of 3 lines"));
		await userEvent.click(button("Mon 21 Dec: no lines"));
		expect(plans).toHaveTextContent("NoneNo lines, Mon 21 Dec");
	});

	it("S-4: says so when no line is in the 14 days", async () => {
		await open();
		expect(section("Plans completed")).toHaveTextContent("NoneNo lines, last 14 days");
	});
});

describe("By target", () => {
	const menu = () => screen.getByRole("combobox", { name: "Target" });

	it("S-9: lists the protocol's targets, hidden ones included, then the archived ones that have entries", async () => {
		await save("2026-12-01", [log(1, 1)]);
		await db.archivedTargets.bulkPut(
			[
				[id(3), "squats", P1, "Mine"],
				[id(4), "row", id(9), "Old one"],
				[id(5), "unused", P1, "Mine"],
			].map(([targetId, name, protocolId, protocolName]) => ({
				id: targetId,
				hlc: "x",
				deleted: false,
				data: { target: target(targetId, name), protocolId, protocolName },
			}))
		);
		await save("2026-12-01", [log(1, 1)], { targetId: id(3) });
		await save("2026-12-01", [log(1, 1)], { targetId: id(4) });
		await open();
		const names = (group) =>
			within(within(menu()).getByRole("group", { name: group }))
				.getAllByRole("option")
				.map((option) => option.textContent);
		expect(names("Mine")).toEqual(["chest", "plank"]);
		expect(names("Archived")).toEqual(["row (Old one)", "squats"]);
		expect(menu()).toHaveDisplayValue("chest");
	});

	it("S-9: a target without number metrics says that there is nothing to chart", async () => {
		await open();
		await userEvent.selectOptions(menu(), "plank");
		expect(screen.getByText("This target has no numbers to chart.")).toBeVisible();
		expect(screen.queryByRole("heading", { name: "Volume" })).toBeNull();
	});

	it("S-9: shows the first target when the picked one is gone", async () => {
		await open();
		await userEvent.selectOptions(menu(), "plank");
		await deleteTargetFrom(P1, PLANK.id);
		await waitFor(() => expect(menu()).toHaveDisplayValue("chest"));
	});

	it("S-5: the volume is shown for 14 days or 8 weeks, and per bar", async () => {
		await save(TODAY, [log(10, 200), log(10, 100, false)]);
		await save("2026-12-20", [log(5, 100)]);
		await save("2026-11-10", [log(5, 100)]);
		await open();
		const chart = button("Wed 23 Dec: 2,000").closest(".statistics__chart");
		expect(chart).toHaveTextContent("2,500last 14 days");
		expect(chart).toHaveTextContent("reps × kg");

		await userEvent.click(button("Weekly"));
		expect(button("Weekly")).toHaveAttribute("aria-pressed", "true");
		expect(chart).toHaveTextContent("3,000last 8 weeks");
		await userEvent.hover(button("9 Nov to 15 Nov: 500"));
		expect(chart).toHaveTextContent("5009 Nov to 15 Nov");
		expect(button("this week so far: 2,000")).toBeVisible();
	});

	it("S-6: shows the highest value per day of the chosen metric, the latest at first", async () => {
		await save(TODAY, [log(8, 60), log(10, 50)]);
		await save("2026-12-01", [log(12, 40)]);
		await open();
		const chart = button("Wed 23 Dec: 60 kg").closest(".statistics__chart");
		expect(chart).toHaveTextContent("60 kglatest, Wed 23 Dec");
		await userEvent.click(button("reps"));
		expect(chart).toHaveTextContent("10 repslatest, Wed 23 Dec");
		await userEvent.click(button("Tue 1 Dec: 12 reps"));
		expect(chart).toHaveTextContent("12 repsTue 1 Dec");
	});

	it("#30: starts with the last metric that has values, such as the reps of a target without weights", async () => {
		await save(TODAY, [log(8, 0)]);
		await open();
		expect(button("reps")).toHaveAttribute("aria-pressed", "true");
		await userEvent.click(button("kg"));
		expect(screen.getByText("No values, last 8 weeks")).toBeVisible();
	});
});
