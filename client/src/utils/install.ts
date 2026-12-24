// The browser's offer to install the app (A-18). Chromium browsers make it, once per load and only while the app isn't
// installed. Safari, so every browser on an iPhone or iPad, and Firefox make none, so no Install button shows there.

/** Not in TypeScript's DOM types: it isn't a web standard yet. */
interface InstallPromptEvent extends Event {
	prompt: () => Promise<unknown>;
}

const isInstallPrompt = (event: Event): event is InstallPromptEvent => "prompt" in event;

let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const setOffer = (next: InstallPromptEvent | null) => {
	offer = next;
	listeners.forEach((listener) => listener());
};

/** Keeps the offer for the Install button. Call it at the start: the browser may make the offer before the page opens. */
export function watchInstall() {
	globalThis.addEventListener("beforeinstallprompt", (event) => {
		event.preventDefault(); // Android's own banner, on whatever page is open
		if (isInstallPrompt(event)) setOffer(event);
	});
	// Also when the user installs it from the browser's menu
	globalThis.addEventListener("appinstalled", () => setOffer(null));
}

/** Opens the browser's own question. Each offer can be used once; the browser makes a new one if it wants to. */
export function install() {
	const current = offer;
	setOffer(null);
	current?.prompt().catch(() => {}); // The browser took its offer back
}

/** Whether the app can be installed from here, for `useSyncExternalStore`. */
export const installStore = {
	subscribe: (listener: () => void) => {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	},
	getSnapshot: () => offer !== null,
};
