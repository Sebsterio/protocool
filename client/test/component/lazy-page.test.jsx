// A page whose code is loaded when it is opened (ADR 0031).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { lazyPage } from "@/components/lazy-page";
import { Guarded } from "@/containers/guards";

const show = (Page) =>
	render(
		<MemoryRouter>
			<Guarded>
				<Page />
			</Guarded>
		</MemoryRouter>
	);
const loaded = { default: () => <h1>The page</h1> };

it("ADR 0031: shows a spinner until the page's code is there, and loads it once", async () => {
	const { promise, resolve } = Promise.withResolvers();
	const load = vi.fn(() => promise);
	const Page = lazyPage(load);
	expect(load).not.toHaveBeenCalled();
	const { container, unmount } = show(Page);
	expect(container.querySelector(".spinner__container")).toBeVisible();
	resolve(loaded);
	expect(await screen.findByRole("heading", { name: "The page" })).toBeVisible();
	unmount();
	show(Page);
	expect(screen.getByRole("heading", { name: "The page" })).toBeVisible();
	expect(load).toHaveBeenCalledTimes(1);
});

it("ADR 0031, A-4: when the code can't be loaded, says so, and Try again loads it", async () => {
	globalThis.expectedConsole.push(/Failed to fetch|The above error occurred/);
	const load = vi
		.fn()
		.mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
		.mockResolvedValue(loaded);
	show(lazyPage(load));
	expect(await screen.findByText(/This page failed to load/)).toBeVisible();
	await userEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(await screen.findByRole("heading", { name: "The page" })).toBeVisible();
	expect(load).toHaveBeenCalledTimes(2);
});
