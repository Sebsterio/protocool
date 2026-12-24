// A navigation to another page closes the open modal, which stores its last edits, and forgets a cell still being read
// (A-8, #252). The page here stays mounted across the navigation, so only the modal's own reaction counts. The browser's
// Back, which closes only the modal (A-22), is in dialogs.test.jsx: this router's history is not the browser's.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, useNavigate } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import Tracker from "@/containers/tracker";

import {
	NOW,
	ROW,
	SQUATS,
	cellButton,
	fixToday,
	holdCellRead,
	openCell,
	seedTracker,
	settleIo,
	stored,
} from "./entry-support.js";
import { renderAt } from "./render.jsx";
import { failWrites } from "./writes.js";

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
	it("A-8: #252: a link closes the open modal, which stores its last edits (A-22)", async () => {
		const { container, user } = await setup();
		let dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), "unsaved");
		await user.click(screen.getByRole("link", { name: "Away" }));
		nothingOpen();
		await waitFor(async () => expect((await stored(NOW, SQUATS.id))?.notes).toBe("unsaved"));

		dialog = await openCell(user, container, NOW, ROW.squats);
		expect(notesOf(dialog)).toHaveValue("unsaved");
	});

	it("A-22, M-30: a link that closes the modal says when its last edits couldn't be stored", async () => {
		const { container, user } = await setup();
		const dialog = await openCell(user, container, NOW, ROW.squats);
		await user.type(notesOf(dialog), "lost");
		failWrites();
		await user.click(screen.getByRole("link", { name: "Away" }));
		nothingOpen();
		expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
	});

	it("A-8, A-22: #252: a jump in the history to another page closes the open modal", async () => {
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
