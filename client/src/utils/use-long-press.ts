import { useEffect, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

/** A press is long after this time (T-14). */
export const LONG_PRESS_MS = 375;
/** Moving further than this, in px, scrolls instead. */
const MOVE_TOLERANCE = 10;
/** The click of a release comes within this time, in ms. */
const RELEASE_MS = 300;

interface Press {
	timer: ReturnType<typeof setTimeout>;
	x: number;
	y: number;
}

/**
 * Drops the click of the release that ends a long press. The page can have changed under the finger by then: the click
 * would press what the opened modal has there, or count as one outside the grid.
 */
const dropReleaseClick = () => {
	const events = new AbortController();
	const options = { capture: true, signal: events.signal };
	const drop = (e: Event) => {
		if (e.cancelable) e.preventDefault();
		e.stopPropagation();
	};
	const end = () => events.abort();
	window.addEventListener("click", drop, options);
	// Without its mouse events either, which would move the focus. When the button has left the page, its touchend never gets
	// here, and they go to what is under the finger now
	window.addEventListener("mousedown", drop, options);
	window.addEventListener("touchend", drop, { ...options, passive: false });
	window.addEventListener("pointerup", (e) => e.isPrimary && setTimeout(end, RELEASE_MS), options);
	window.addEventListener("pointercancel", (e) => e.isPrimary && end(), options);
	// The next press counts
	window.addEventListener("pointerdown", (e) => e.isPrimary && end(), options);
	window.addEventListener("keydown", (e) => !e.repeat && end(), options);
};

/**
 * The handlers of a button that takes a press and, unless `onLongPress` is missing, a long press. A long press isn't also
 * a press, and a held Enter is one press, not one after the other.
 */
export const useLongPress = (onPress: () => void, onLongPress?: () => void) => {
	const press = useRef<Press | null>(null);
	// The one of now, when the time is up: a write can have ended since the press began
	const latest = useRef(onLongPress);
	useLayoutEffect(() => {
		latest.current = onLongPress;
	});
	const pointerType = useRef("");

	const cancel = () => {
		if (press.current) clearTimeout(press.current.timer);
		press.current = null;
	};
	useEffect(() => cancel, []);

	return {
		onPointerDown: (e: PointerEvent) => {
			cancel();
			pointerType.current = e.pointerType;
			if (!onLongPress || !e.isPrimary || e.button !== 0) return;
			const timer = setTimeout(() => {
				press.current = null;
				if (!latest.current) return;
				dropReleaseClick();
				latest.current();
			}, LONG_PRESS_MS);
			press.current = { timer, x: e.clientX, y: e.clientY };
		},
		onPointerMove: (e: PointerEvent) => {
			const start = press.current;
			if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel();
		},
		onPointerUp: cancel,
		onPointerCancel: cancel, // the browser scrolls
		onPointerLeave: cancel,
		onContextMenu: (e: MouseEvent) => {
			// On a touch screen a long press also opens the browser's menu
			if (onLongPress && pointerType.current === "touch") e.preventDefault();
		},
		onKeyDown: (e: KeyboardEvent) => {
			if (e.key !== "Enter") return;
			// Shift+Enter is the keyboard's long press (T-19)
			if (e.shiftKey && onLongPress) {
				e.preventDefault();
				if (!e.repeat) onLongPress();
			} else if (e.repeat) e.preventDefault();
		},
		onClick: onPress,
	};
};
