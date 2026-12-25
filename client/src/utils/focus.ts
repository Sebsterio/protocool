/*****************************************************
 * Where the focus goes when the element that had it is gone
 *****************************************************/

/** The element, then each focusable ancestor, nearest first: taken while the element is still on the page. */
export const focusTrail = (element: Element | null): HTMLElement[] => {
	const trail: HTMLElement[] = [];
	for (let at = element; at; at = at.parentElement)
		if (at instanceof HTMLElement && (at === element || at.hasAttribute("tabindex")))
			trail.push(at);
	return trail;
};

/** Focuses the first of them that is still on the page and takes the focus. */
export const focusFirst = (trail: HTMLElement[]) => {
	for (const element of trail) {
		if (!element.isConnected) continue;
		element.focus({ preventScroll: true });
		if (document.activeElement === element) return;
	}
};

/**
 * When the focused element is removed (a row that was deleted, or hidden in another tab) or disabled (Activate, once the
 * protocol is active), the browser drops the focus on `<body>` and a keyboard user starts over. This moves it to the
 * nearest focusable ancestor instead. Not when a whole fieldset is disabled: that one gives the focus back. Returns the
 * cleanup.
 */
export const watchLostFocus = () => {
	let trail: HTMLElement[] = [];
	const remember = (e: FocusEvent) => {
		trail = focusTrail(e.target instanceof Element ? e.target : null);
	};
	const observer = new MutationObserver(() => {
		if (!trail.length || (trail[0].isConnected && !trail[0].hasAttribute("disabled"))) return;
		// The browser takes the focus off a disabled element only when it draws the next frame
		const { activeElement } = document;
		if (activeElement === document.body || activeElement === trail[0]) focusFirst(trail.slice(1));
		trail = focusTrail(document.activeElement);
	});
	document.addEventListener("focusin", remember);
	observer.observe(document.body, {
		childList: true,
		subtree: true,
		attributeFilter: ["disabled"],
	});
	return () => {
		document.removeEventListener("focusin", remember);
		observer.disconnect();
	};
};
