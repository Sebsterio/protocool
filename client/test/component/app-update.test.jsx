// The offer of a new version (A-17), with a stand-in for the browser's service workers. With real ones: test/e2e/pwa.spec.js.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let sync;
vi.mock("@/sync/sync-service", () => ({ useSyncStatus: () => sync }));

const OFFER = "A new version of the app is ready.";

const worker = (state) => Object.assign(new EventTarget(), { state, postMessage: vi.fn() });
const moveTo = (aWorker, state) =>
	act(() => {
		aWorker.state = state;
		aWorker.dispatchEvent(new Event("statechange"));
	});

let registration;
let container;
let reload;

/** Starts the app; the registration's workers are as given. */
const start = async ({ controller = null, ...workers }) => {
	const none = { installing: null, waiting: null, active: null };
	registration = Object.assign(new EventTarget(), none, workers);
	registration.update = vi.fn(() => Promise.resolve());
	container = Object.assign(new EventTarget(), { controller });
	container.register = vi.fn(() => Promise.resolve(registration));
	Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
	reload = vi.fn();
	const serviceWorker = await import("@/utils/service-worker");
	await serviceWorker.startServiceWorker(reload);
	const { default: AppUpdate, UpdateCheck } = await import("@/containers/app-update");
	const app = () => (
		<>
			<AppUpdate />
			<UpdateCheck />
		</>
	);
	return { ...render(app()), serviceWorker, app };
};
const change = () => act(() => container.dispatchEvent(new Event("controllerchange")));

beforeEach(() => {
	sync = { status: "idle", rejected: 0 };
	vi.resetModules();
});
afterEach(() => delete navigator.serviceWorker);

it("A-17: the first service worker isn't a new version", async () => {
	const first = worker("installing");
	await start({ installing: first });
	moveTo(first, "installed");
	change(); // it takes the open tab
	expect(screen.queryByText(OFFER)).toBeNull();
	expect(reload).not.toHaveBeenCalled();
});

it("A-17: offers a version that finishes downloading, or that waited from before", async () => {
	const active = worker("activated");
	const { unmount } = await start({ controller: active, active });
	registration.installing = worker("installing");
	registration.dispatchEvent(new Event("updatefound"));
	expect(screen.queryByText(OFFER)).toBeNull();
	moveTo(registration.installing, "installed");
	expect(screen.getByRole("status")).toHaveTextContent(OFFER);
	unmount();

	vi.resetModules();
	await start({ controller: active, active, waiting: worker("installed") });
	expect(screen.getByText(OFFER)).toBeVisible();
});

it("A-17: when another tab accepts, this one doesn't reload; it offers the version, which is in place by then", async () => {
	const active = worker("activated");
	const { serviceWorker } = await start({ controller: active, active });
	change();
	expect(reload).not.toHaveBeenCalled();
	expect(screen.getByText(OFFER)).toBeVisible();
	serviceWorker.acceptUpdate(reload);
	expect(reload).toHaveBeenCalledTimes(1);
});

it("A-17: Reload starts the waiting version, and reloads once it has taken over", async () => {
	const active = worker("activated");
	const waiting = worker("installed");
	await start({ controller: active, active, waiting });
	await userEvent.click(screen.getByRole("button", { name: "Reload" }));
	expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
	expect(reload).not.toHaveBeenCalled();
	change();
	expect(reload).toHaveBeenCalledTimes(1);
});

it("A-17: Later hides the offer", async () => {
	const active = worker("activated");
	await start({ controller: active, active, waiting: worker("installed") });
	await userEvent.click(screen.getByRole("button", { name: "Later" }));
	expect(screen.queryByText(OFFER)).toBeNull();
});

it("A-17: looks for a new version whenever a sync fails or the server refuses changes, and when the user comes back", async () => {
	const active = worker("activated");
	const { rerender, app } = await start({ controller: active, active });
	expect(registration.update).not.toHaveBeenCalled();
	let looked = 0;
	const syncIs = (status, rejected, looks) => {
		sync = { status, rejected };
		rerender(app());
		looked += looks;
		expect(registration.update).toHaveBeenCalledTimes(looked);
	};
	syncIs("syncing", 0, 0);
	syncIs("error", 0, 1);
	syncIs("syncing", 0, 0);
	syncIs("error", 0, 1);
	syncIs("idle", 0, 0);
	syncIs("idle", 2, 1); // a sync that ended, but for two changes
	syncIs("syncing", 2, 0);
	syncIs("idle", 2, 0);

	globalThis.document.dispatchEvent(new Event("visibilitychange"));
	expect(registration.update).toHaveBeenCalledTimes(looked + 1);
});

it("A-16: a browser that refuses the service worker still runs the app", async () => {
	const { serviceWorker } = await start({});
	container.register.mockRejectedValue(new Error("Blocked"));
	await expect(serviceWorker.startServiceWorker()).resolves.toBeUndefined();
	serviceWorker.checkForUpdate();
});
