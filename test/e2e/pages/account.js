import { expect } from "@playwright/test";

import { SyncWatch } from "./network.js";

export class AccountPage {
	constructor(page) {
		this.page = page;
		this.sync = new SyncWatch(page);
		this.logIn = page.getByRole("button", { name: "Log in", exact: true });
		this.createAccount = page.getByRole("button", { name: "Create account", exact: true });
		this.continueAsGuestButton = page.getByRole("button", {
			name: "Continue as guest",
			exact: true,
		});
		this.logOutButton = page.getByRole("button", { name: "Log out", exact: true });
		// Leave guest mode (A-9) and its confirmation
		this.leaveGuestButton = page.getByRole("button", { name: "Leave guest mode", exact: true });
		this.leaveDialog = page.getByRole("alertdialog", { name: "Leave guest mode?" });
		this.cancelLeaveButton = this.leaveDialog.getByRole("button", { name: "Cancel", exact: true });
		this.confirmLeaveButton = this.leaveDialog.getByRole("button", {
			name: "Delete data and leave",
			exact: true,
		});
	}

	/** What a guest is told about the data (A-18). */
	guestNotice() {
		return this.page.getByText("Your data is only on this device.");
	}

	async goto() {
		await this.page.goto("/");
	}

	// Through the header's navigation, without a page load
	async open(name) {
		await this.page.getByRole("link", { name }).click();
	}

	async expectChoices() {
		await expect(this.logIn).toBeVisible();
		await expect(this.createAccount).toBeVisible();
		await expect(this.continueAsGuestButton).toBeVisible();
	}

	get welcome() {
		return this.page.locator(".welcome-toast");
	}

	async followWelcomeLink(name) {
		await this.welcome.getByRole("link", { name }).click();
	}

	async dismissWelcome() {
		await this.welcome.getByRole("button", { name: "Dismiss" }).click();
		await expect(this.welcome).toHaveCount(0);
	}

	async continueAsGuest({ keepWelcome = false } = {}) {
		await this.continueAsGuestButton.click();
		if (!keepWelcome) await this.dismissWelcome();
	}

	// Fills and submits the register form; the caller waits for whatever responses it cares about
	async openRegisterForm() {
		await this.createAccount.click();
		await expect(this.page.getByRole("button", { name: "Register", exact: true })).toBeVisible();
	}

	// The label of a form field, found by the id of the field it points at (#66).
	labelFor(id) {
		return this.page.locator(`label[for="${id}"]`);
	}

	// The submit button of the login form.
	get loginSubmit() {
		return this.page.getByRole("button", { name: "Login", exact: true });
	}

	// A form field, found the way a screen reader would: by its label (#66).
	field(label) {
		return this.page.getByLabel(label, { exact: true });
	}

	async register({ name, email, password }) {
		await this.createAccount.click();
		await this.field("Name").fill(name);
		await this.field("Email").fill(email);
		await this.field("Password").fill(password);
		await this.page.getByRole("button", { name: "Register", exact: true }).click();
	}

	// Registers a unique user and waits until the app has moved on to the tracker. Returns the user.
	async signUp(prefix) {
		const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
		const user = {
			name: `${prefix} ${stamp}`,
			email: `${prefix.toLowerCase().replace(/\W+/g, "-")}-${stamp}@example.com`,
			password: "secret-pass-1",
		};
		await this.goto();
		await this.register(user);
		await expect(this.page.locator(".tracker-target").first()).toBeVisible();
		return user;
	}

	async login({ email, password }) {
		await this.logIn.click();
		await this.field("Email").fill(email);
		await this.field("Password").fill(password);
		await this.loginSubmit.click();
	}

	async expectWelcome(name) {
		await expect(this.page.getByRole("heading", { name: `Welcome, ${name}` })).toBeVisible();
		await expect(this.logOutButton).toBeVisible();
	}

	// What the app keeps in IndexedDB (the Dexie database "protocool", ADR 0022): the rows of every table, as
	// { tables: { protocols: [...], entries: [...], outbox: [...], ... }, json: "<all of it as text>" }.
	localData() {
		return this.page.evaluate(
			() =>
				new Promise((resolve, reject) => {
					const open = globalThis.indexedDB.open("protocool");
					open.onerror = () => reject(open.error);
					open.onsuccess = () => {
						const idb = open.result;
						const names = [...idb.objectStoreNames];
						const tables = {};
						const tx = idb.transaction(names, "readonly");
						for (const name of names) {
							const all = tx.objectStore(name).getAll();
							all.onsuccess = () => (tables[name] = all.result);
						}
						tx.oncomplete = () => {
							idb.close();
							resolve({ tables, json: JSON.stringify(tables) });
						};
						tx.onerror = () => reject(tx.error);
					};
				})
		);
	}

	// Rows per table that are not tombstones
	async localCounts() {
		const { tables } = await this.localData();
		return Object.fromEntries(
			Object.entries(tables).map(([name, rows]) => [name, rows.filter((r) => !r.deleted).length])
		);
	}

	// A sync run has ended since the page was loaded, the device holds what it brought, and nothing is left to send
	async expectSynced() {
		await expect
			.poll(async () => {
				const { endedAt } = this.sync;
				const { outbox, meta } = (await this.localData()).tables;
				const cursor = meta.find(({ key }) => key === "cursor")?.value;
				return {
					ended: endedAt !== null && endedAt === this.sync.endedAt,
					applied: cursor === endedAt,
					unsent: outbox.length,
				};
			})
			.toEqual({ ended: true, applied: true, unsent: 0 });
	}

	async logOut() {
		await this.logOutButton.click();
	}

	// Everything in localStorage and sessionStorage, as { local: {key: value}, session: {key: value} }
	storage() {
		return this.page.evaluate(() => ({
			local: Object.fromEntries(Object.entries(localStorage)),
			session: Object.fromEntries(Object.entries(sessionStorage)),
		}));
	}

	// The cookies the browser holds for the app (httpOnly ones included), and the ones script can read
	cookies() {
		return this.page.context().cookies();
	}

	scriptVisibleCookies() {
		return this.page.evaluate(() => globalThis.document.cookie);
	}

	/** What the page says while the address isn't confirmed (A-37). */
	unconfirmed() {
		return this.page.getByText(/isn't confirmed/);
	}

	async confirmEmail(link) {
		await this.page.goto(link);
		await this.page.getByRole("button", { name: "Confirm email address", exact: true }).click();
		await expect(this.page.getByText("Your email address is confirmed.")).toBeVisible();
	}

	async openForgotForm() {
		await this.logIn.click();
		await this.page.getByRole("button", { name: "Forgot your password?", exact: true }).click();
	}

	async askForNewPassword(email) {
		await this.openForgotForm();
		await this.field("Email").fill(email);
		await this.page.getByRole("button", { name: "Send link", exact: true }).click();
		// The server takes its time, so that it doesn't tell which addresses have an account
		await expect(this.page.getByText(/If this address belongs to an account/)).toBeVisible({
			timeout: 10_000,
		});
	}

	/** The page of a link to set a new password. */
	newPassword() {
		return this.field("New password");
	}

	async setPassword(password) {
		await this.newPassword().fill(password);
		await this.page.getByRole("button", { name: "Set password", exact: true }).click();
		await expect(this.page.getByText(/Your new password is set/)).toBeVisible();
	}

	// The delete form: open it from the account page, then confirm with a password
	async openDeleteForm() {
		await this.page.getByRole("button", { name: "Delete account", exact: true }).click();
		await expect(
			this.page.getByRole("button", { name: "CLOSE ACCOUNT", exact: true })
		).toBeVisible();
	}

	async confirmDelete(password) {
		await this.field("Password").fill(password);
		await this.page.getByRole("button", { name: "CLOSE ACCOUNT", exact: true }).click();
	}
}
