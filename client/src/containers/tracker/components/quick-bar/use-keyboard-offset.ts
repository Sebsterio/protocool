import { useSyncExternalStore } from "react";

const subscribe = (update: () => void) => {
	const view = window.visualViewport;
	view?.addEventListener("resize", update);
	view?.addEventListener("scroll", update);
	return () => {
		view?.removeEventListener("resize", update);
		view?.removeEventListener("scroll", update);
	};
};

const getOffset = () => {
	const view = window.visualViewport;
	// Zoomed in, the visible part is smaller too, but not because of the keyboard
	if (!view || view.scale > 1.01) return 0;
	return Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
};

/** How much of the page's bottom a phone's on-screen keyboard covers, in px (Q-10). */
export const useKeyboardOffset = () => useSyncExternalStore(subscribe, getOffset);
