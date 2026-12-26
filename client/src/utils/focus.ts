import type { KeyboardEvent } from "react";

/*****************************************************
 * Where the focus goes when the element that had it is gone, and with Enter in a box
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

/** Until Enter is let go, its repeats would press the button that has just got the focus, or send its form. */
const dropHeldEnter = () => {
	const holding = new AbortController();
	const options = { capture: true, signal: holding.signal };
	window.addEventListener(
		"keydown",
		(e) => {
			if (!e.repeat) return holding.abort();
			e.preventDefault();
			e.stopPropagation();
		},
		options
	);
	window.addEventListener("keyup", (e) => e.key === "Enter" && holding.abort(), options);
};

/**
 * For the keydowns of a group of fields: Enter in a one-line box goes to the next field, or to `end` after the last one
 * (A-34). Android's keyboard goes to the next text box by itself, and sends Enter only when there is none. A phone's
 * keyboard closes when the focus goes to anything else.
 */
export const moveOnEnter = (e: KeyboardEvent<HTMLElement>, end: HTMLElement | null) => {
	const { target: box, currentTarget: group, nativeEvent } = e;
	if (e.key !== "Enter" || !(box instanceof HTMLInputElement) || box.type !== "text") return;
	// The Enter that accepts an input method's text. Safari ends the composition before it, and only the code 229 tells
	if (nativeEvent.isComposing || nativeEvent.keyCode === 229) return;
	e.preventDefault();
	const fields = [...group.querySelectorAll<HTMLElement>("input, select, textarea")].filter(
		(field) => field === box || (!field.matches(":disabled") && !field.closest("[inert]"))
	);
	(fields[fields.indexOf(box) + 1] ?? end)?.focus();
	dropHeldEnter();
};
