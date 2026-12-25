// What screen readers are told through the one region that is always in the page (utils/announce.ts).
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { announce } from "@/utils/announce.ts";

import {
	NOW,
	ROW,
	SQUATS,
	cellButton,
	fixToday,
	line,
	settleIo,
	setupTracker,
} from "./entry-support.js";

fixToday();

const announcer = () => globalThis.document.getElementById("announcer");

it("#423, M-17, D-1: the toast and the pick mode are read out from a region that was there before", async () => {
	const plan = line({ "m-sets": 3 }, false);
	const { container, user } = await setupTracker([[NOW, SQUATS.id, { details: [plan] }]]);
	const region = announcer();
	expect(region).toHaveAttribute("aria-live", "polite");

	await user.click(cellButton(container, NOW, ROW.squats));
	await settleIo();
	const bar = within(await screen.findByRole("region", { name: /^Quick actions: / }));
	await waitFor(() =>
		expect(bar.getByRole("button", { name: "Done" })).not.toHaveAttribute("aria-disabled", "true")
	);
	await user.click(bar.getByRole("button", { name: "Done" }));
	await waitFor(() => expect(region).toHaveTextContent(/squats.*Ctrl\+Z undoes it/));

	await user.click(bar.getByRole("button", { name: "Duplicate" }));
	await waitFor(() => expect(region).toHaveTextContent("Pick a day to copy to"));
	expect(announcer()).toBe(region);
});

it("#423: the same message twice is a change each time", async () => {
	await setupTracker();
	announce("Statistics");
	const first = announcer().textContent;
	announce("Statistics");
	expect(announcer().textContent).not.toBe(first);
	expect(announcer()).toHaveTextContent("Statistics");
});
