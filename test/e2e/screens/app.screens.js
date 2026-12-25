import { randomUUID } from "node:crypto";

import { expect, test } from "../fixtures.js";
import { AccountPage } from "../pages/account.js";
import { App } from "../pages/app.js";
import { EntryModal } from "../pages/entry-modal.js";
import { ApiLog } from "../pages/network.js";
import { ProtocolEditor } from "../pages/protocol-editor.js";
import { ProtocolsPage } from "../pages/protocols.js";
import { SettingsPage } from "../pages/settings.js";
import { StatisticsPage } from "../pages/statistics.js";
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

test("#85: signed-in account and synced tracker", async ({ page }) => {
	const account = new AccountPage(page);
	const app = new App(page);
	const tracker = new TrackerPage(page);
	const api = new ApiLog(page);
	const name = "Alex";
	await account.register({
		name,
		email: `screens-${randomUUID()}@example.com`,
		password: "secret-pass-1",
	});
	await tracker.expectVisible();
	expect((await api.waitForPush((change) => change.type === "protocol")).status).toBe(200);
	await account.expectSynced();
	await app.goTo("Account");
	await account.expectWelcome(name);
	await app.capture("account-signed-in");

	await app.goTo("Tracker");
	await tracker.expectVisible();
	await account.expectSynced();
	await expect(tracker.todayCell("arms")).toBeInViewport();
	await app.capture("tracker-synced");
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
	await modal.dismiss(); // the toast with Undo (M-28)
	await days.expectLevel("chest", 0, "done");
	if (overflow) await days.expectHidden("chest", 0, 1);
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

async function openLibrary(page, items = [libraryItem]) {
	const summaries = items.map(({ id, name, author, publishedAt, targets }) => ({
		id,
		name,
		author,
		publishedAt,
		targets: targets.map((target) => ({ name: target.name, icon: target.icon })),
	}));
	await page.route("**/api/library/*", (route) => {
		const last = new URL(route.request().url()).pathname.split("/").at(-1);
		return route.fulfill({
			json: last === "summaries" ? summaries : items.find(({ id }) => id === last),
		});
	});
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

	test("A-19, A-20: tracker with entries at both ends of the scale, and with the tallest cells", async ({
		page,
	}) => {
		await addEntries(page);
		const settings = new SettingsPage(page);
		const app = new App(page);
		for (const [name, key, lines] of [
			["smallest", "Home", 1],
			["largest", "End", 1],
			["largest-3-lines", "End", 3],
		]) {
			await settings.open();
			await settings.trackerScale.press(key);
			await settings.setCellHeight(lines);
			await app.goTo("Tracker");
			await new TrackerPage(page).expectVisible();
			await new TrackerDays(page).expectLevel("chest", 0, "done");
			await app.capture("tracker-" + name);
		}
	});

	test("#85: text over done and planned recovery tails", async ({ page }) => {
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await days.open("arms", 0);
		await modal.switchTo("Planning");
		await modal.tapLevel("Medium");
		await modal.expectClosed();
		await days.expectLevel("arms", 0, "planned");
		await new TrackerPage(page).addEntry({ target: "chest", level: "Hard" });
		await days.expectLevel("chest", 0, "done");

		// Only today offers both Add log and Add plan. Make the first day of both tails today.
		await page.clock.setFixedTime(new Date("2026-03-13T12:00:00Z"));
		await page.reload();
		await new TrackerPage(page).expectVisible();
		for (const [target, tail] of [
			["arms", "planned"],
			["chest", "done"],
		]) {
			await days.expectTail(target, 0, tail);
			await days.open(target, 0);
			await modal.addLog();
			await modal.fillMetric(0, "sets", 3);
			await modal.addPlan();
			await modal.close();
			await modal.expectClosed();
			await modal.dismiss();
			await days.expectLines(target, 0, [
				["log", "3·10·20"],
				["plan", "1·10·20"],
			]);
			await days.expectLevel(target, 0, null);
			await days.expectTail(target, 0, tail);
		}
		await expect(days.cell("arms", 0)).toBeInViewport({ ratio: 1 });
		await expect(days.cell("chest", 0)).toBeInViewport({ ratio: 1 });
		await new App(page).capture("tracker-tails");
	});

	test("#85: light and zero intensity shadows with a hovered cell", async ({ page }) => {
		const tracker = new TrackerPage(page);
		await tracker.addEntry({ target: "arms", level: "Light" });
		const days = new TrackerDays(page);
		await days.expectLevel("arms", 0, "done");
		await days.open("chest", 0);
		const modal = new EntryModal(page);
		await modal.openCustom();
		await modal.fillIntensity(0);
		await modal.close();
		await modal.expectClosed();
		await modal.dismiss();
		await days.expectLevel("chest", 0, "done");
		await new App(page).capture("tracker-hover", { hover: tracker.todayCell("core") });
	});

	test("#85: desktop navigation hover", async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		const app = new App(page);
		await app.goTo("Account");
		await expect(new AccountPage(page).leaveGuestButton).toBeVisible();
		await app.capture("header-hover", { hover: app.navLink("Protocols") });
	});

	test("#85: tracker under sticky headers", async ({ page }) => {
		await addEntries(page, true);
		await new TrackerPage(page).scrollUnderHeaders();
		await new App(page).capture("tracker-scrolled");
	});

	test("#85: keyboard focus on a tracker cell", async ({ page }) => {
		const tracker = new TrackerPage(page);
		await tracker.keyToToday("arms");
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

	test("#85: planned entry", async ({ page }) => {
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await days.open("arms", 0);
		await modal.switchTo("Planning");
		await modal.tapLevel("Medium");
		await modal.expectClosed();
		await days.expectLevel("arms", 0, "planned");
		await days.open("arms", 0);
		await modal.expectOpen("Edit entry");
		await modal.switchTo("Planning");
		await modal.expectLevelState("Medium", "mixed");
		await expect(modal.level("Medium")).toBeInViewport({ ratio: 1 });
		await expect(modal.loggingSwitch).toBeInViewport({ ratio: 1 });
		await new App(page).capture("entry-planned");
	});

	test("#85: custom level", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.openCustom();
		await new App(page).capture("entry-custom");
	});

	test("#85: delete toast", async ({ page }) => {
		await addEntries(page);
		const days = new TrackerDays(page);
		const modal = new EntryModal(page);
		await days.clear("chest", 0);
		await days.expectEmpty("chest", 0);
		await expect(modal.undoButton).toBeVisible();
		await new App(page).capture("delete-toast");
	});

	test("#85: pick banner", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.duplicate();
		await expect(modal.pickBanner).toBeVisible();
		await new App(page).capture("pick-banner");
	});

	test("#85: hovered destination while picking", async ({ page }) => {
		const tracker = new TrackerPage(page);
		await tracker.addEntry({ target: "arms", level: "Light" });
		await tracker.expectEntry("arms");
		await new TrackerDays(page).open("arms", 0);
		const modal = new EntryModal(page);
		await modal.duplicate();
		await expect(modal.pickBanner).toBeVisible();
		await tracker.expectTakesPointer();
		await new App(page).capture("pick-hover", { hover: tracker.todayCell("chest") });
	});

	test("#85: replace confirmation", async ({ page }) => {
		const modal = await editEntry(page);
		await modal.duplicate();
		await modal.expectPicking(true);
		await new TrackerPage(page).expectTakesPointer();
		await new TrackerDays(page).press("arms", 1);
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

	test("#85: public library loading spinner", async ({ page }) => {
		const app = new App(page);
		const protocols = new ProtocolsPage(page);
		const loading = Promise.withResolvers();
		await page.route("**/api/library/summaries?*", async (route) => {
			await loading.promise;
			await route.fulfill({ json: [] });
		});
		try {
			await app.goTo("Protocols");
			await protocols.openPublic();
			await expect(protocols.spinner).toBeInViewport({ ratio: 1 });
			await app.capture("protocols-loading");
		} finally {
			loading.resolve();
		}
		await expect(protocols.moreButton()).toHaveCount(0);
	});

	test("#85: saved public protocol beside an unsaved one", async ({ page }) => {
		const other = {
			...libraryItem,
			id: "39828213-c7c8-4ce2-a709-94fc41cf8e89",
			name: "Evening run",
			author: "Sam",
		};
		const protocols = await openLibrary(page, [libraryItem, other]);
		await protocols.view(libraryItem.name);
		const preview = protocols.preview();
		await expect(preview.title).toHaveText(libraryItem.name);
		await preview.save();
		await expect(preview.root).toHaveCount(0);
		await protocols.expectPublicSaved(libraryItem.name, true);
		await protocols.expectPublicSaved(other.name, false);
		await new App(page).capture("protocols-public-saved");
	});

	test("#85: public protocol preview", async ({ page }) => {
		const protocols = await openLibrary(page);
		await protocols.view(libraryItem.name);
		await expect(protocols.preview().title).toHaveText(libraryItem.name);
		await expect(protocols.preview().saveButton).toBeEnabled();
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

	test("#85: keyboard focus in the icon picker", async ({ page }) => {
		const editor = await openEditor(page);
		await editor.editTarget("arms");
		await editor.openTargetTab("Icon");
		await editor.focusFirstIcon();
		await new App(page).capture("target-icon-focus");
	});

	test("#85: duplicate target name alert", async ({ page }) => {
		const editor = await openEditor(page);
		await editor.editTarget("arms");
		await editor.targetName().fill("back");
		await editor.targetSaveButton.click();
		const app = new App(page);
		await app.expectAlertOnTop();
		await app.capture("alert");
	});

	test("A-15: Settings", async ({ page }) => {
		await new SettingsPage(page).open();
		await new App(page).capture("settings");
	});

	test("#85: Statistics", async ({ page }) => {
		await new StatisticsPage(page).open();
		await new App(page).capture("statistics");
	});
});
