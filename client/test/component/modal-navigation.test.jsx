// Any navigation (Back, Forward or a link) closes the open modal, drops its unsaved edits and forgets a cell still
// being read (A-8, #252). The page here stays mounted across the navigation, so only the modal's own reaction counts.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, useNavigate } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import Tracker from "@/containers/tracker";

import {
	NOW,
	ROW,
	cellButton,
	fixToday,
	holdCellRead,
	openCell,
	seedTracker,
	settleIo,
} from "./entry-support.js";
import { renderAt } from "./render.jsx";

fixToday();
afterEach(() => vi.restoreAllMocks());

const Page = () => {
	const navigate = useNavigate();
	return (
		<>
			<Link to="/elsewhere">Away</Link>
			<button onClick={() => navigate(-1)}>Back</button>
			<button onClick={() => navigate(1)}>Forward</button>
			<Tracker />
		</>
	);
};

const setup = async () => {
	await seedTracker();
	const { container } = await renderAt(Page, { url: "/", path: "*" });
	await screen.findByText("squats");
	await settleIo();
	return { container, user: userEvent.setup({ delay: null }) };
};
const notesOf = (dialog) => within(dialog).getByRole("textbox", { name: "Notes" });
const nothingOpen = () => expect(screen.queryByRole("dialog")).toBeNull();

describe("Navigation closes the modal", () => {
	it("A-8: #252: a link closes the open modal and drops its unsaved edits", async () => {
		const { container, user } = await setup();
		let dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), "unsaved");
		await user.click(screen.getByRole("link", { name: "Away" }));
		nothingOpen();

		dialog = await openCell(user, container, NOW, ROW.squats);
		expect(notesOf(dialog)).toHaveValue("");
	});

	it("A-8: #252: Back and Forward close the open modal", async () => {
		const { container, user } = await setup();
		await user.click(screen.getByRole("link", { name: "Away" }));
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), "unsaved");
		await user.click(screen.getByRole("button", { name: "Back" }));
		nothingOpen();

		await openCell(user, container, NOW, ROW.squats);
		await user.click(screen.getByRole("button", { name: "Forward" }));
		nothingOpen();
	});

	it("A-8: #252: a cell still being read when the user leaves does not open over the next page", async () => {
		const { container, user } = await setup();
		const read = holdCellRead();
		await user.click(cellButton(container, NOW, ROW.squats));
		await user.click(screen.getByRole("link", { name: "Away" }));
		await read.release();
		nothingOpen();
	});
});
