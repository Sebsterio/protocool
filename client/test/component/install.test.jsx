// The Install button (A-18), with a stand-in for the browser's offer.
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import Account from "@/containers/account";
import { watchInstall } from "@/utils/install";

import { renderAt } from "./render.jsx";
import { startAccount, startGuest, user } from "./seed.js";

beforeAll(watchInstall);
afterEach(() => act(() => globalThis.dispatchEvent(new Event("appinstalled"))));

/** The browser offers to install the app. */
const offer = (prompt = vi.fn(() => Promise.resolve())) => {
	const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
	act(() => globalThis.dispatchEvent(event));
	return event;
};
const installButton = () => screen.queryByRole("button", { name: "Install" });

it("A-18: a guest can install the app once the browser offers it, also from before the page opened", async () => {
	await startGuest();
	const { defaultPrevented, prompt } = offer();
	expect(defaultPrevented).toBe(true); // no banner of the browser's own
	await renderAt(Account, { url: "/account" });
	await userEvent.click(await screen.findByRole("button", { name: "Install" }));
	expect(prompt).toHaveBeenCalledOnce();
	expect(installButton()).toBeNull(); // each offer can be used once

	offer(); // the user said no, and the browser offers it again
	expect(installButton()).toBeVisible();
});

it("A-18: the button goes when the app is installed from the browser's menu", async () => {
	await startGuest();
	await renderAt(Account, { url: "/account" });
	await screen.findByRole("button", { name: "Leave guest mode" });
	expect(installButton()).toBeNull();
	offer();
	expect(installButton()).toBeVisible();
	act(() => globalThis.dispatchEvent(new Event("appinstalled")));
	expect(installButton()).toBeNull();
});

it("A-18: a browser that takes its offer back leaves no error", async () => {
	await startGuest();
	await renderAt(Account, { url: "/account" });
	offer(vi.fn(() => Promise.reject(new Error("not allowed"))));
	await userEvent.click(await screen.findByRole("button", { name: "Install" }));
	expect(installButton()).toBeNull();
});

it("#30: a signed-in user is offered it too, the start page isn't", async () => {
	offer();
	const { unmount } = await renderAt(Account, { url: "/account" });
	await screen.findByRole("button", { name: "Continue as guest" });
	expect(installButton()).toBeNull();
	unmount();

	await startAccount();
	await renderAt(Account, { url: "/account", user });
	expect(await screen.findByText("Welcome, Ann")).toBeVisible();
	expect(installButton()).toBeVisible();
});
