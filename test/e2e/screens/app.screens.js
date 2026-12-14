import { expect, test } from "../fixtures.js";
import { AccountPage } from "../pages/account.js";
import { App } from "../pages/app.js";
import { EntryModal } from "../pages/entry-modal.js";
import { ProtocolEditor } from "../pages/protocol-editor.js";
import { ProtocolsPage } from "../pages/protocols.js";
import { TrackerDays } from "../pages/tracker-days.js";
import { TrackerPage } from "../pages/tracker.js";

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date("2026-03-12T12:00:00Z"));
	const account = new AccountPage(page);
	await account.goto();
	await account.expectChoices();
});

test("#85: visitor start", async ({ page }) => {
	await new App(page).capture("start");
});

test("#85: sign in", async ({ page }) => {
	const account = new AccountPage(page);
	await account.logIn.click();
	await expect(account.loginSubmit).toBeVisible();
	await new App(page).capture("sign-in");
});

test("#85: register", async ({ page }) => {
	await new AccountPage(page).openRegisterForm();
	await new App(page).capture("register");
});

test("#85: keyboard focus on a button", async ({ page }) => {
	await new TrackerPage(page).tabTo(new AccountPage(page).logIn);
	await new App(page).capture("focus-button");
});

async function addEntries(page, overflow = false) {
	const days = new TrackerDays(page);
	const modal = new EntryModal(page);
	await days.open("cardio", -1);
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectLevel("cardio", -1, "done");
	await days.expectTail("cardio", 0, "done");

	await days.open("arms", 1);
	await modal.tapLevel("Medium");
	await modal.expectClosed();
	await days.expectLevel("arms", 1, "planned");
	await days.expectTail("arms", 2, "planned");

	await days.open("chest", 0);
	await modal.notes.fill("Keep elbows tucked.");
	await modal.addLog();
	await modal.fillMetric(0, "sets", 3);
	await modal.addPlan();
	if (overflow) {
		await modal.addLog();
		await modal.addPlan();
	}
	await modal.tapLevel("Hard");
	await modal.expectClosed();
	await days.expectLevel("chest", 0, "done");
	if (overflow) await expect(days.cell("chest", 0)).toContainText("…");
}

async function editEntry(page) {
	await addEntries(page);
	await new TrackerDays(page).open("chest", 0);
	const modal = new EntryModal(page);
	await modal.expectOpen("Edit entry");
	await expect(modal.notes).toHaveValue("Keep elbows tucked.");
	return modal;
}

async function openEditor(page) {
	const editor = new ProtocolEditor(page);
	await editor.goto("standard");
	await editor.expectOpen();
	await expect(editor.editButton("arms")).toBeVisible();
	return editor;
}

const libraryItem = {
	id: "404ee344-9bc5-47e1-a35d-a6d423aa9eb9",
	name: "Morning run",
	description: "Build endurance with short runs.",
	author: "Alex",
	publishedAt: "2026-03-01T12:00:00Z",
	allowRepublish: true,
	sources: [],
	targets: [
		{
			id: "standard-cardio",
			name: "cardio",
			icon: "cardio",
			metrics: [{ id: "mins", label: "mins", type: "number", default: 20 }],
			levels: [{ id: "easy", label: "Easy", intensity: 1, recovery: 1 }],
		},
	],
};

async function openLibrary(page) {
	await page.route("**/api/library", (route) => route.fulfill({ json: [libraryItem] }));
	await new App(page).goTo("Protocols");
	const protocols = new ProtocolsPage(page);
	await protocols.openPublic();
	await protocols.expectPublicRow(libraryItem.name, libraryItem.author);
	return protocols;
}

test.describe("Guest", () => {
	test.beforeEach(async ({ page }) => {
		await new AccountPage(page).continueAsGuest();
		const tracker = new TrackerPage(page);
		await tracker.expectVisible();
		await tracker.expectSync("disabled");
		await expect(tracker.todayCell("arms")).toBeInViewport();
	});

	test("#85: guest account", async ({ page }) => {
		const app = new App(page);
		await app.goTo("Account");
		await expect(new AccountPage(page).leaveGuestButton).toBeVisible();
		await app.capture("account");
	});

	test("#85: empty tracker", async ({ page }) => {
		await new App(page).capture("tracker-empty");
	});

	test("#85: tracker with entries", async ({ page }) => {
		await addEntries(page, true);
		await new App(page).capture("tracker");
	});

	test("#85: tracker under sticky headers", async ({ page }) => {
		await addEntries(page, true);
		await new TrackerPage(page).scrollUnderHeaders();
		await new App(page).capture("tracker-scrolled");
	});

	test("#85: keyboard focus on a tracker cell", async ({ page }) => {
		const tracker = new TrackerPage(page);
		await tracker.tabTo(tracker.todayCell("arms"));
		await new App(page).capture("focus-cell");
	});

	test("#85: add entry", async ({ page }) => {
		await new TrackerDays(page).open("chest", 0);
		await new EntryModal(page).expectOpen("Add entry");
		await new App(page).capture("entry-add");
	});

	test("#85: edit entry", async ({ page }) => {
		await editEntry(page);
		await new App(page).capture("entry-edit");
	});

	test("#85: custom level", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.openCustom();
		await new App(page).capture("entry-custom");
	});

	test("#85: delete toast", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.delete();
		await modal.expectClosed();
		await new TrackerDays(page).expectEmpty("chest", 0);
		await expect(modal.undoButton).toBeVisible();
		await new App(page).capture("delete-toast");
	});

	test("#85: pick banner", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.duplicate();
		await expect(modal.pickBanner).toBeVisible();
		await new App(page).capture("pick-banner");
	});

	test("#85: replace confirmation", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.duplicate();
		await modal.expectPicking(true);
		await new TrackerDays(page).open("arms", 1);
		await expect(modal.confirmCancelButton).toBeFocused();
		await new App(page).capture("replace");
	});

	test("#85: private protocols", async ({ page }) => {
		const app = new App(page);
		await app.goTo("Protocols");
		await new ProtocolsPage(page).expectActivated("Standard protocol");
		await app.capture("protocols-private");
	});

	test("#85: public protocols", async ({ page }) => {
		await openLibrary(page);
		await new App(page).capture("protocols-public");
	});

	test("#85: public protocol preview", async ({ page }) => {
		const protocols = await openLibrary(page);
		await protocols.view(libraryItem.name);
		await expect(protocols.preview().title).toHaveText(libraryItem.name);
		await new App(page).capture("protocol-preview");
	});

	test("#85: protocol editor", async ({ page }) => {
		await openEditor(page);
		await new App(page).capture("protocol-editor");
	});

	test("#85: hidden targets expanded", async ({ page }) => {
		const editor = await openEditor(page);
		await editor.hideAndRevealTarget("arms");
		await new App(page).capture("protocol-hidden");
	});

	for (const tab of ["Description", "Icon", "Metrics", "Levels"]) {
		test(`#85: target editor ${tab}`, async ({ page }) => {
			const editor = await openEditor(page);
			await editor.editTarget("arms");
			await editor.openTargetTab(tab);
			await new App(page).capture(`target-${tab.toLowerCase()}`);
		});
	}

	test("#85: duplicate target name alert", async ({ page }) => {
		const editor = await openEditor(page);
		await editor.editTarget("arms");
		await editor.targetName().fill("back");
		await editor.targetSaveButton.click();
		const app = new App(page);
		await app.expectAlertOnTop();
		await app.capture("alert");
	});

	for (const name of ["Options", "Statistics"]) {
		test(`#85: ${name}`, async ({ page }) => {
			const app = new App(page);
			await app.goTo(name);
			await app.expectComingSoon();
			await app.capture(name.toLowerCase());
		});
	}
});
