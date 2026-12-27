import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { EntryModal } from "./pages/entry-modal.js";
import { ProtocolEditor } from "./pages/protocol-editor.js";
import { ProtocolsPage } from "./pages/protocols.js";
import { TrackerPage } from "./pages/tracker.js";

test("A-40: welcome gives way to quick actions, survives links and ends until the next guest", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const app = new App(page);
	const tracker = new TrackerPage(page);
	await page.clock.install();
	await account.goto();
	await account.continueAsGuest({ keepWelcome: true });
	await expect(account.welcome).toBeVisible();
	await app.expectAnnounced(/Welcome to Protocool!/);
	await page.clock.fastForward(60_000);
	await expect(account.welcome).toBeVisible();
	await tracker.selectToday("Walking");
	await expect(tracker.quickBar).toBeVisible();
	await expect(account.welcome).toBeHidden();
	await tracker.quickButton("Edit").click();
	const modal = new EntryModal(page);
	await modal.expectOpen("Add entry");
	await expect(account.welcome).toBeHidden();
	await modal.close();
	await modal.expectClosed();
	await page.keyboard.press("Escape");
	await account.followWelcomeLink("Settings");
	await expect(app.heading("Settings")).toBeVisible();
	await app.goTo("Tracker");
	await account.dismissWelcome();
	await page.reload();
	await tracker.expectVisible();
	await expect(account.welcome).toBeHidden();
	await app.goTo("Account");
	await account.leaveGuestButton.click();
	await account.confirmLeaveButton.click();
	await account.continueAsGuest({ keepWelcome: true });
	await expect(account.welcome).toBeVisible();
});

test("P-8, P-40, P-41: plain editor, hanging list on phone, independent cards and resize", async ({
	page,
}) => {
	const account = new AccountPage(page);
	const protocols = new ProtocolsPage(page);
	const editor = new ProtocolEditor(page);
	const name = "Standard protocol";
	await account.goto();
	await account.continueAsGuest();
	await new App(page).goTo("Protocols");
	await protocols.duplicate(name);
	const copy = protocols.row(name + " (copy)");
	await expect(copy).toBeVisible();
	const before = await copy.boundingBox();
	const toggle = protocols.descriptionToggle(name);
	await toggle.click();
	await expect(toggle).toHaveAttribute("aria-expanded", "true");
	expect(await copy.boundingBox()).toEqual(before);
	await protocols.edit(name);
	await expect(editor.descriptionInput).toHaveValue(
		/^How this app works, in 5 steps:\n\n1\. .*\n2\./
	);
	const line = "12. A fairly long description for a workout at home";
	await editor.describe(line);
	await editor.save();
	await editor.done();
	await protocols.expectListed(name);
	await expect(toggle).toHaveCount(0);
	await page.setViewportSize({ width: 320, height: 680 });
	await toggle.click();
	await protocols.expectWrappedItem(name);
	await toggle.click();
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(toggle).toHaveCount(0);
});
