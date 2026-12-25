// Routing: the route table (client/src/routes), the not-found view, the error boundary and the two guards.
import { useAuth } from "@/contexts/auth";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { Guarded, RequireAccount, RequireStart, RouteErrorBoundary } from "@/containers/guards";

import { getPath, renderApp, renderAt } from "./render.jsx";
import { startAccount, startGuest, target, user, withProtocol } from "./seed.js";
import { server } from "./server.js";

const notFound = () => screen.getByRole("heading", { name: "Page not found" });

const withMyProtocol = async () => {
	await startGuest();
	await withProtocol("p1", { name: "My protocol", targets: [target("standard-arms", "arms")] });
};

describe("Route table", () => {
	it("A-2: shows the not-found view, with a link home, for an unknown URL", async () => {
		await withMyProtocol();
		await renderApp("/nowhere");
		expect(notFound()).toBeVisible();
		expect(screen.getByRole("link", { name: "Go to the tracker" })).toHaveAttribute("href", "/");
	});

	it("A-2: shows the not-found view for a protocol id that isn't saved (no crash)", async () => {
		await withMyProtocol();
		await renderApp("/protocols/does-not-exist/edit");
		expect(await screen.findByRole("heading", { name: "Page not found" })).toBeVisible();
		expect(screen.queryByRole("heading", { name: "Edit protocol" })).toBeNull();
	});

	it.each([
		["/", "Tracker"],
		["/protocols/private", "Private protocols"],
		["/protocols/public", "Public protocols"],
		["/protocols/nowhere", "Page not found"],
		["/protocols/p1/edit", "Edit My protocol"],
		["/statistics", "Statistics"],
		["/account", "Account"],
		["/settings", "Settings"],
		["/nowhere", "Page not found"],
	])("A-28: the title of %s is %s", async (url, title) => {
		server.use(http.get("*/api/library", () => HttpResponse.json([])));
		await withMyProtocol();
		await renderApp(url);
		await waitFor(() => expect(globalThis.document.title).toBe(`${title} · Protocool`));
	});

	it("A-3: opens the editor for a saved protocol id", async () => {
		await withMyProtocol();
		await renderApp("/protocols/p1/edit");
		expect(await screen.findByLabelText("Name")).toHaveValue("My protocol");
	});

	it("P-1: redirects /protocols to the private list", async () => {
		await withMyProtocol();
		await renderApp("/protocols");
		expect(getPath()).toBe("/protocols/private");
	});

	it("A-3: redirects the old /edit-program URL to the private protocols list", async () => {
		await withMyProtocol();
		await renderApp("/edit-program");
		expect(getPath()).toBe("/protocols/private");
		expect(await screen.findByRole("heading", { name: "Protocols" })).toBeVisible();
	});

	// RR stores the index of the current entry in globalThis.history.state; MemoryRouter doesn't, so tests set it
	afterEach(() => globalThis.history.replaceState(null, ""));

	it("P-15: Done returns to the protocols list when the editor was opened directly", async () => {
		globalThis.history.replaceState({ idx: 0 }, "");
		await withMyProtocol();
		await renderApp("/protocols/p1/edit");
		await userEvent.click(await screen.findByRole("button", { name: "Done" }));
		expect(getPath()).toBe("/protocols/private");
	});

	it("P-15: Done goes back to the previous page when there is one", async () => {
		globalThis.history.replaceState({ idx: 2 }, "");
		await withMyProtocol();
		// The previous page differs from the fallback (/protocols/private), so this tells going back from the fallback.
		await renderApp(["/", "/statistics", "/protocols/p1/edit"]);
		await userEvent.click(await screen.findByRole("button", { name: "Done" }));
		expect(getPath()).toBe("/statistics");
	});
});

describe("Start guard", () => {
	it("A-1: shows the start page, at any URL, until the user signs in or chooses guest mode", async () => {
		await renderApp("/protocols/private");
		expect(await screen.findByRole("button", { name: /guest/i })).toBeVisible();
		expect(screen.queryByRole("heading", { name: "Protocols" })).toBeNull();
	});

	it("A-1: opens the app once guest mode is chosen", async () => {
		await renderApp("/protocols/private");
		await userEvent.click(await screen.findByRole("button", { name: "Continue as guest" }));
		expect(await screen.findByRole("heading", { name: "Protocols" })).toBeVisible();
	});

	it("opens the app for a session, without a chosen mode (the session is enough)", async () => {
		await renderApp("/protocols/private", { user });
		expect(await screen.findByRole("heading", { name: "Protocols" })).toBeVisible();
	});
});

describe("Start guard, signed-in start", () => {
	it("never reports 'loaded, nobody signed in' while a signed-in start is going on (no flash of the signed-out screens)", async () => {
		await startAccount();
		const states = [];
		const Probe = () => {
			const { user, isLoading } = useAuth();
			states.push({ user: user?.id ?? null, isLoading });
			return null;
		};
		await renderAt(
			() => (
				<>
					<Probe />
					<Routes>
						<Route element={<RequireStart />}>
							<Route element={<RequireAccount />}>
								<Route path="*" element={<p>Members only</p>} />
							</Route>
						</Route>
					</Routes>
				</>
			),
			{ url: "/secret", path: "*", user }
		);
		expect(await screen.findByText("Members only")).toBeVisible();
		expect(states.some((state) => !state.isLoading && state.user === null)).toBe(false);
		expect(screen.queryByText("Account required")).toBeNull();
	});
});

describe("Error boundary", () => {
	const Boom = ({ explode }) => {
		if (explode.current) throw new Error("boom");
		return <p>All fine</p>;
	};

	it("A-4: shows a recoverable message instead of a blank page, and Try again re-renders", async () => {
		globalThis.expectedConsole.push(/boom|The above error occurred/);
		const explode = { current: true };
		await renderAt(() => (
			<RouteErrorBoundary resetKey="a">
				<Boom explode={explode} />
			</RouteErrorBoundary>
		));
		expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
		expect(screen.getByRole("link", { name: "Go to the tracker" })).toHaveAttribute("href", "/");
		expect(globalThis.document.title).toBe("Something went wrong · Protocool"); // A-28

		explode.current = false;
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(screen.getByText("All fine")).toBeVisible();
	});

	it("A-4: resets when the location changes", async () => {
		globalThis.expectedConsole.push(/boom|The above error occurred/);
		const Page = () => {
			const { pathname } = useLocation();
			if (pathname === "/bad") throw new Error("boom");
			return <p>Page {pathname}</p>;
		};
		await renderAt(
			() => (
				<Guarded>
					<Page />
				</Guarded>
			),
			{ url: "/bad", path: "*" }
		);
		expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
		// The link home changes the location, which clears the error
		await userEvent.click(screen.getByRole("link", { name: "Go to the tracker" }));
		expect(screen.getByText("Page /")).toBeVisible();
	});
});

describe("Account guard", () => {
	const renderGuarded = (options) =>
		renderAt(
			() => (
				<Routes>
					<Route element={<RequireAccount />}>
						<Route path="*" element={<p>Members only</p>} />
					</Route>
				</Routes>
			),
			{ url: "/secret", path: "*", ...options }
		);

	it("renders the child route when signed in", async () => {
		await startAccount();
		await renderGuarded({ user });
		expect(await screen.findByText("Members only")).toBeVisible();
	});

	it("shows a message with a link to /account otherwise", async () => {
		await renderGuarded();
		expect(screen.queryByText("Members only")).toBeNull();
		expect(screen.getByRole("link", { name: "Go to the account page" })).toHaveAttribute(
			"href",
			"/account"
		);
	});
});
