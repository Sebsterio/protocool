// The privacy policy (A-39).
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { getPath, renderApp } from "./render.jsx";
import { startAccount, startGuest, user } from "./seed.js";

const heading = () => screen.findByRole("heading", { name: "Privacy policy" });
const openLink = async () =>
	userEvent.click(await screen.findByRole("link", { name: "Privacy policy" }));

describe("Privacy policy", () => {
	it("A-39: opens on a device that never used the app, and leads back to it", async () => {
		await renderApp("/privacy");
		expect(await heading()).toBeVisible();
		expect(globalThis.document.title).toBe("Privacy policy · Protocool");
		await userEvent.click(screen.getByRole("button", { name: "Back to the app" }));
		expect(await screen.findByRole("button", { name: "Continue as guest" })).toBeVisible();
	});

	it("A-39: a visitor can read it before creating an account", async () => {
		await renderApp("/");
		await userEvent.click(await screen.findByRole("button", { name: "Create account" }));
		await openLink();
		expect(await heading()).toBeVisible();
		expect(getPath()).toBe("/privacy");
	});

	it.each([
		["/account", startAccount, user],
		["/settings", startGuest, null],
	])("A-39: %s links to it", async (url, start, who) => {
		await start();
		await renderApp(url, { user: who });
		await openLink();
		expect(await heading()).toBeVisible();
	});

	it("A-39: names the contact, each cookie and each company that processes data", async () => {
		await renderApp("/privacy");
		await heading();
		const [contact] = screen.getAllByRole("link", { name: "privacy@protocool.online" });
		expect(contact).toHaveAttribute("href", "mailto:privacy@protocool.online");
		const text = screen.getByRole("article").textContent;
		for (const name of [
			"__Secure-better-auth.session_token",
			"protocool.known-browser",
			"protocool.sign-ups",
			"Google Cloud",
			"MongoDB Atlas",
			"Resend",
			"Cloudflare",
		])
			expect(text).toContain(name);
	});
});
