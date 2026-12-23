// What is open belongs to the data the device held when it opened (#222). When another tab clears the device, it goes,
// and nothing of it reaches the data that is there now. A protocol's ids can be the same in the next account (the starter's
// always are), so an old draft would fit its records exactly.
import { db } from "@/data/db.ts";
import { holdGeneration, readDevice } from "@/data/device.ts";
import { resetDevice } from "@/data/empty-tables.ts";
import { joinDevice } from "@/data/local-data.ts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
	MEDIUM_LEVEL,
	NOW,
	PROTOCOL_ID,
	ROW,
	SQUATS,
	entryRecords,
	fixToday,
	openCell,
	seedTracker,
	settleIo,
	setupTracker,
} from "./entry-support.js";
import { renderShell } from "./render.jsx";
import { savedProtocol } from "./seed.js";
import { holdWrites } from "./writes.js";

fixToday();

const CLEARED = /The data on this device was cleared in another tab/;
const source = [NOW, SQUATS.id, { level: MEDIUM_LEVEL, notes: "Ann's day" }];
const button = (scope, name) => within(scope).getByRole("button", { name });

/**
 * Another tab: the device is cleared, and the next account has the same protocol and no entry. One transaction, so this
 * tab sees it at once or, inside `holdWrites`, not yet. The other tab's writes aren't checked against what this one shows.
 */
const nextAccount = () =>
	db.transaction("rw", db.allTables, async () => {
		const shown = db.heldGeneration;
		holdGeneration(undefined);
		await resetDevice(await readDevice(), "all");
		db.madeGeneration = undefined;
		await seedTracker();
		await joinDevice("bob");
		holdGeneration(shown);
	});
const expectNothingOfAnn = async () => {
	await settleIo();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(await entryRecords()).toEqual([]);
};

describe("another tab clears the device while something is open here", () => {
	it("#222: the Entry modal closes with its draft, and an alert says why", async () => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), " and more");
		await nextAccount();

		expect(await screen.findByText(CLEARED)).toBeVisible();
		await expectNothingOfAnn();
		// The new data can be edited
		expect(await openCell(user, container, NOW, ROW.squats)).toBeVisible();
	});

	it("#222: the Undo toast goes", async () => {
		const { container, user } = await setupTracker([source]);
		await user.click(button(await openCell(user, container, NOW, ROW.squats), "Delete"));
		expect(button(await screen.findByRole("status"), "Undo")).toBeVisible();
		await nextAccount();

		await screen.findByText(CLEARED);
		expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
		await expectNothingOfAnn();
	});

	it("#222: Duplicate's pick mode ends", async () => {
		const { container, user } = await setupTracker([source]);
		await user.click(button(await openCell(user, container, NOW, ROW.squats), "Duplicate"));
		expect(await screen.findByText(/Pick a day to copy to/)).toBeVisible();
		await nextAccount();

		await screen.findByText(CLEARED);
		expect(screen.queryByText(/Pick a day to copy to/)).toBeNull();
		await expectNothingOfAnn();
	});

	it("#222: the protocol and target editors start over from the new data", async () => {
		await seedTracker();
		await renderShell(`/protocols/${PROTOCOL_ID}/edit`);
		const name = await screen.findByLabelText("Protocol Name:");
		await userEvent.type(name, " by Ann");
		await userEvent.click(button(screen.getByText("squats").closest(".snippet"), "Edit"));
		await within(await screen.findByRole("dialog")).findByLabelText("name");
		await nextAccount();

		await screen.findByText(CLEARED);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(await screen.findByLabelText("Protocol Name:")).toHaveValue("Mine");
	});
});

// The clear commits just before the click's write, and this tab hasn't heard of it: the write's own check stops it
describe("a click in a tab that doesn't know yet that the device was cleared", () => {
	it("#222: Save writes nothing", async () => {
		const { container, user } = await setupTracker([source]);
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(within(dialog).getByRole("textbox", { name: "Notes" }), " and more");
		const release = await holdWrites(nextAccount);
		await user.click(button(dialog, "Save"));
		await release();

		expect(await screen.findByRole("alert")).toHaveTextContent(/cleared in another tab/);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await expectNothingOfAnn();
	});

	it("#222: Undo writes nothing", async () => {
		const { container, user } = await setupTracker([source]);
		await user.click(button(await openCell(user, container, NOW, ROW.squats), "Delete"));
		const undo = button(await screen.findByRole("status"), "Undo");
		const release = await holdWrites(nextAccount);
		await user.click(undo);
		await release();

		expect(await screen.findByRole("alert")).toHaveTextContent(/cleared in another tab/);
		await expectNothingOfAnn();
	});

	it("#222: an edited protocol is not saved over the new account's", async () => {
		await seedTracker();
		await renderShell(`/protocols/${PROTOCOL_ID}/edit`);
		await userEvent.type(await screen.findByLabelText("Protocol Name:"), " by Ann");
		const release = await holdWrites(nextAccount);
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		await release();

		expect(await screen.findByRole("alert")).toHaveTextContent(/cleared in another tab/);
		await settleIo();
		expect((await savedProtocol(PROTOCOL_ID)).data.name).toBe("Mine");
	});
});
