// The one module that knows about the service worker in the browser (ADR 0026); its build is in vite.config.js.
//
// It doesn't use the plugin's own registration: that one reloads every tab that offers the new version once one of them
// accepts, which A-17 rules out, and none at all in the tab that installed the first version.

type Reload = () => void;

let registration: ServiceWorkerRegistration | undefined;
let isUpdateReady = false;
/** The user accepted the new version in this tab. */
let isAccepted = false;
const listeners = new Set<() => void>();

const setUpdateReady = (next: boolean) => {
	if (next === isUpdateReady) return;
	isUpdateReady = next;
	listeners.forEach((listener) => listener());
};

/** Registers the service worker, which makes the app work offline (A-16), and looks out for a new version (A-17). */
export async function startServiceWorker(reload: Reload = () => globalThis.location.reload()) {
	if (!("serviceWorker" in navigator)) return;
	const { serviceWorker } = navigator;

	let isControlled = !!serviceWorker.controller;
	serviceWorker.addEventListener("controllerchange", () => {
		if (isAccepted) return reload();
		// Another tab accepted. This one goes on with the old version until the user accepts here too. The first worker of
		// all isn't a new version
		if (isControlled) setUpdateReady(true);
		isControlled = true;
	});

	try {
		const found = await serviceWorker.register("/sw.js");
		registration = found;
		const watch = (worker: ServiceWorker | null) =>
			worker?.addEventListener("statechange", () => {
				// Without an active one it is the first, which doesn't wait
				if (worker.state === "installed" && found.active) setUpdateReady(true);
			});
		if (found.waiting && found.active) setUpdateReady(true);
		watch(found.installing);
		found.addEventListener("updatefound", () => watch(found.installing));
	} catch {
		// Blocked, or offline at the first visit: the app works without it, and the next load tries again
	}
	// A phone keeps an installed app open for days
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") checkForUpdate();
	});
}

/** Asks the server for a new version. When there is one, `isUpdateReady` changes once it is downloaded. */
export function checkForUpdate() {
	registration?.update().catch(() => {}); // Offline, for example
}

/** Opens the new version in this tab. */
export function acceptUpdate(reload: Reload = () => globalThis.location.reload()) {
	const waiting = registration?.waiting;
	// Another tab accepted before, so it is in place
	if (!waiting) return reload();
	isAccepted = true;
	waiting.postMessage({ type: "SKIP_WAITING" });
}

/** Stops offering this version in this tab. The next load offers it again. */
export const dismissUpdate = () => setUpdateReady(false);

/** For `useSyncExternalStore`. */
export const updateStore = {
	subscribe: (listener: () => void) => {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	},
	getSnapshot: () => isUpdateReady,
};
