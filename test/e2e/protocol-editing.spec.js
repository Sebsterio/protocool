import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { ApiLog } from "./pages/network.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";

test("P-5, P-15, P-25: duplicate the standard protocol, rename it, change descriptions, and keep it after a reload", async ({
	page,
}) => {
	const stamp = Date.now();
	const copyName = `Copy ${stamp}`;
	const description = `Described ${stamp}`;
	const armsNote = `Arms note ${stamp}`;

	const api = new ApiLog(page);
	const app = new App(page);
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);

	await account.signUp("Editor");
	await app.goTo("Protocols");
	await protocols.expectOpen();
	await expect(page).toHaveURL(/\/protocols\/private$/);
	await protocols.expectListed("Standard protocol");

	// Duplicate: the copy is saved on the device and the sync service sends it
	await protocols.duplicate("Standard protocol");
	await protocols.expectListed("Standard protocol (copy)");
	expect(
		(
			await api.waitForPush(
				(c) => c.type === "protocol" && c.data?.name === "Standard protocol (copy)"
			)
		).status
	).toBe(200);

	// Rename and describe
	await protocols.edit("Standard protocol (copy)");
	await editor.expectOpen();
	await expect(page).toHaveURL(editor.urlPattern);
	await expect(editor.saveButton).toBeDisabled();
	await editor.rename(copyName);
	await editor.describe(description);
	await expect(editor.saveButton).toBeEnabled();
	await editor.save();
	await expect(editor.saveButton).toBeDisabled();
	// The edit goes up with the next sync, to the absolute "/api/sync" (#44: the editor's nested URL once broke
	// relative paths)
	expect(
		(
			await api.waitForPush(
				(c) =>
					c.type === "protocol" && c.data?.name === copyName && c.data?.description === description
			)
		).status
	).toBe(200);

	// Edit one target's description through the "Edit Target" modal
	await editor.editTarget("Shoulders");
	await editor.targetDescription().fill(armsNote);
	await editor.saveTarget();
	expect(
		(
			await api.waitForPush(
				(c) =>
					c.type === "protocol" &&
					c.data?.targets.some((f) => f.name === "Shoulders" && f.description === armsNote)
			)
		).status
	).toBe(200);

	// Reload: the protocol is read from the device's database
	const beforeReload = api.mark();
	await page.reload();
	await editor.expectOpen();
	await expect(editor.nameInput).toHaveValue(copyName);
	await expect(editor.descriptionInput).toHaveValue(description);
	await editor.editTarget("Shoulders");
	await expect(editor.targetDescription()).toHaveValue(armsNote);
	await editor.cancelTarget();
	expect((await api.waitFor("POST", "/api/sync", { after: beforeReload })).status).toBeLessThan(
		300
	);

	await editor.done();
	await protocols.expectOpen();
	await protocols.expectListed(copyName);
	await protocols.expectListed("Standard protocol");
	await expect(protocols.row("Standard protocol (copy)")).toHaveCount(0);
});

test("#213: P-15, P-30: edits in two tabs both stay, and a target deleted in one isn't brought back by the other", async ({
	page,
	context,
}) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectHeaderVisible();

	const here = new ProtocolEditor(page);
	await here.goto("standard");
	await here.expectOpen();
	const there = new ProtocolEditor(await context.newPage());
	await there.goto("standard");
	await there.expectOpen();

	// An unsaved name here, a description saved there: both stay
	await here.rename("Renamed here  ");
	await there.describe("Described there");
	await there.save();
	await expect(here.descriptionInput).toHaveValue("Described there");
	await here.save();
	await expect(here.nameInput).toHaveValue("Renamed here");
	await expect(here.saveButton).toBeDisabled();
	await expect(there.nameInput).toHaveValue("Renamed here");
	await expect(there.descriptionInput).toHaveValue("Described there");

	// The target open here is archived there
	await here.editTarget("Shoulders");
	await here.targetDescription().fill("My draft");
	await there.archiveTarget("Shoulders");
	await here.targetSaveButton.click();
	await here.expectAlert(
		"This target was removed in another tab or on another device. Nothing was changed."
	);
	await expect(here.targetDescription()).toHaveValue("My draft");
	// The editor was blocked during the save; the keyboard is back where it was
	await expect(here.targetSaveButton).toBeFocused();
	await here.cancelTarget();
	await expect(here.targetRow("Shoulders")).toHaveCount(0);
	await expect(there.targetRow("Shoulders")).toHaveCount(0);
});

test("P-37, P-38, A-25: one column on a phone; on a wide screen two protocols, and three targets, beside each other", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	const phone = { width: 390, height: 844 };
	// The narrowest wide screen
	const wide = { width: 700, height: 800 };

	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.expectOpen();
	await expect(protocols.heading).toHaveCSS("font-weight", "700");
	await protocols.expectListed("Standard protocol");
	await page.setViewportSize(phone);
	await protocols.expectColumns(1);
	await page.setViewportSize(wide);
	await protocols.expectColumns(2);

	await protocols.edit("Standard protocol");
	await editor.expectOpen();
	await editor.expectTargetColumns(3);
	await editor.expectTargetsBeside(true);
	await editor.expectTargetButtonsReachable("Stretching");
	await page.setViewportSize(phone);
	await editor.expectTargetColumns(1);
	await editor.expectTargetsBeside(false);
	await editor.expectTargetButtonsReachable("Stretching");
	// The way back stays in view, wherever the page is scrolled to
	await expect(editor.doneButton).toBeInViewport({ ratio: 1 });
	await editor.expectDoneKeepsScroll();
	await editor.expectHeaderClearOfFocus("Stretching");
});

test("P-17, P-39, A-22: on a phone, adds ready-made targets from two categories, and a custom one closes with Back", async ({
	page,
}) => {
	await page.setViewportSize({ width: 360, height: 640 });
	const account = new AccountPage(page);
	const editor = new ProtocolEditor(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectHeaderVisible();
	await editor.goto("standard");
	await editor.expectOpen();

	await editor.openLibrary();
	await editor.expectLibraryButtonsReachable();
	await editor.chooseCategory("Rest and recovery");
	await editor.tickReadyMade("Sauna");
	await editor.chooseCategory("All");
	await editor.searchLibrary("pushup");
	await editor.tickReadyMade("Push-up");
	await editor.addTicked(2);
	await expect(editor.targetRow("Sauna")).toBeVisible();
	await expect(editor.targetRow("Push-up")).toBeVisible();

	await editor.openLibrary();
	await editor.tickReadyMade("Squat");
	await page.goBack();
	await editor.expectLibraryClosed();
	await expect(editor.targetRow("Squat")).toHaveCount(0);
	// On its side, the phone still shows the targets and the buttons
	await page.setViewportSize({ width: 740, height: 360 });
	await editor.openLibrary();
	await editor.tickReadyMade("Squat");
	await editor.expectLibraryButtonsReachable();
	await editor.untickReadyMade("Squat");
	await editor.openCustomTarget();
	await page.goBack();
	await editor.expectLibraryClosed();
	await editor.expectOpen();
});

test("P-38: the desktop description fits on open, edit, Cancel and resize", async ({ page }) => {
	const account = new AccountPage(page);
	const editor = new ProtocolEditor(page);
	await account.goto();
	await account.continueAsGuest();
	await new App(page).expectHeaderVisible();
	await editor.goto("standard");
	await editor.expectOpen();

	const text = "Keep a steady pace and rest after each set. ".repeat(14).trim();
	await editor.describe("");
	const { clientHeight: fourRows } = await editor.descriptionSize();
	await editor.describe(text);
	const wide = await editor.descriptionSize();
	expect(wide.clientHeight).toBeGreaterThan(fourRows);
	expect(wide.scrollHeight).toBe(wide.clientHeight);
	await editor.save();
	await expect(editor.descriptionInput).toBeEnabled();
	await expect(editor.saveButton).toBeDisabled();
	await page.reload();
	await expect(editor.descriptionInput).toHaveValue(text);
	expect(await editor.descriptionSize()).toEqual(wide);

	await editor.describe("Brief");
	expect(await editor.descriptionSize()).toEqual({
		clientHeight: fourRows,
		scrollHeight: fourRows,
	});
	await editor.cancelButton.click();
	expect(await editor.descriptionSize()).toEqual(wide);

	await page.setViewportSize({ width: 850, height: 800 });
	await expect
		.poll(async () => (await editor.descriptionSize()).clientHeight)
		.toBeGreaterThan(wide.clientHeight);
	const narrower = await editor.descriptionSize();
	expect(narrower.scrollHeight).toBe(narrower.clientHeight);

	await page.setViewportSize({ width: 390, height: 800 });
	const phone = await editor.descriptionSize();
	expect(phone.clientHeight).toBe(fourRows);
	expect(phone.scrollHeight).toBeGreaterThan(phone.clientHeight);

	await page.setViewportSize({ width: 1280, height: 800 });
	await expect.poll(() => editor.descriptionSize()).toEqual(wide);
});
