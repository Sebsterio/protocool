// Confirming an address and setting a new password, through the links in the emails (#468, ADR 0024). The server of the
// tests writes its emails to a file.
import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";
import { App } from "./pages/app.js";
import { Mailbox } from "./pages/mailbox.js";

test("A-37, A-38: a confirmed address gets a link that sets a new password, on another device too", async ({
	page,
	newContext,
	watch,
}) => {
	const account = new AccountPage(page);
	const app = new App(page);
	const user = await account.signUp("Forgetful");
	const mailbox = new Mailbox(user.email);
	await app.goTo("Account");
	await expect(account.unconfirmed()).toBeVisible();
	await account.confirmEmail(await mailbox.link("Confirm your email"));
	await account.expectWelcome(user.name);
	await expect(account.unconfirmed()).toBeHidden();

	const context = await newContext();
	const elsewhere = await context.newPage();
	watch(elsewhere);
	const other = new AccountPage(elsewhere);
	await other.goto();
	await other.askForNewPassword(user.email);
	await elsewhere.goto(await mailbox.link("Set a new password"));
	await other.setPassword("a-brand-new-password");
	await other.login({ email: user.email, password: "a-brand-new-password" });
	await new App(elsewhere).goTo("Account");
	await other.expectWelcome(user.name);
	await context.close();

	// The first device is logged out, and its old password is over
	await page.reload();
	await expect(account.logIn).toBeVisible();
});
