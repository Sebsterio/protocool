import { expect, test } from "./fixtures.js";
import { AccountPage } from "./pages/account.js";

// #66 (https://github.com/Sebsterio/protocool/issues/66, fixed in M4 step 3): the Input component links each
// label to its control, so a labelled field has an accessible name.

test("#66: each label of the register form points at its field's id", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.openRegisterForm();

	for (const label of ["Name", "Email", "Password"]) {
		const control = account.field(label);
		await expect(control).toBeVisible();
		const id = await control.getAttribute("id");
		expect(id).toBeTruthy();
		await expect(account.labelFor(id)).toHaveText(label);
	}
});

test("#66: the register form's fields can be found by their labels", async ({ page }) => {
	const account = new AccountPage(page);
	await account.goto();
	await account.openRegisterForm();

	for (const label of ["Name", "Email", "Password"]) {
		await expect(account.field(label)).toBeVisible({ timeout: 2000 });
	}
});
