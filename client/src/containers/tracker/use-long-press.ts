import { useEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

/** A press is long after this time (T-14). */
export const LONG_PRESS_MS = 500;
/** Moving further than this, in px, scrolls instead. */
const MOVE_TOLERANCE = 10;

interface Press {
	timer: ReturnType<typeof setTimeout>;
	x: number;
	y: number;
}

/**
 * The handlers of a button that takes a press and, unless `onLongPress` is missing, a long press. A long press isn't also
 * a press, and a held Enter is one press, not one after the other.
 */
export const useLongPress = (onPress: () => void, onLongPress?: () => void) => {
	const press = useRef<Press | null>(null);
	const wasLong = useRef(false);
	const pointerType = useRef("");

	const cancel = () => {
		if (press.current) clearTimeout(press.current.timer);
		press.current = null;
	};
	useEffect(() => cancel, []);

	return {
		onPointerDown: (e: PointerEvent) => {
			cancel();
			wasLong.current = false;
			pointerType.current = e.pointerType;
			if (!onLongPress || !e.isPrimary || e.button !== 0) return;
			const timer = setTimeout(() => {
				press.current = null;
				wasLong.current = true;
				onLongPress();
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
			wasLong.current = false; // the click that follows is the key's
			if (e.key !== "Enter") return;
			// Shift+Enter is the keyboard's long press (T-19)
			if (e.shiftKey && onLongPress) {
				e.preventDefault();
				if (!e.repeat) onLongPress();
			} else if (e.repeat) e.preventDefault();
		},
		onClick: () => {
			if (wasLong.current) wasLong.current = false;
			else onPress();
		},
	};
};
