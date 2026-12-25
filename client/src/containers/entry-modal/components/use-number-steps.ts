import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";

import { isKeyboardOpen } from "@/utils/on-screen-keyboard";

import { holdPlace, releasePlace } from "./keep-in-place";

/** The attribute that marks a number box, with its id (`Input` renders it from `data`). */
const MARK = "number";
const mark = (id: string): [string, string] => [MARK, id];
const isBox = (element: unknown): element is HTMLInputElement =>
	element instanceof HTMLInputElement && element.dataset[MARK] !== undefined;

/** The number box that an element is, or that it holds the focus for (`hold`). */
const boxOf = (element: unknown): HTMLInputElement | null => {
	if (isBox(element)) return element;
	const box =
		element instanceof Element && element.matches(".input") && element.querySelector("input");
	return isBox(box) ? box : null;
};
/** The number box that a press here is for: on the box or on its label, but not beside them. */
const pressedBox = (target: EventTarget): HTMLInputElement | null => {
	if (isBox(target)) return target;
	const label = target instanceof Element && target.closest("label");
	return label && isBox(label.control) ? label.control : null;
};

/** Gives the focus to the element around the box, which can have it only until it loses it. */
const hold = (box: HTMLInputElement) => {
	const holder = box.closest<HTMLElement>(".input");
	if (!holder) return;
	holder.tabIndex = -1;
	holder.focus({ preventScroll: true });
};

/**
 * Which of a group's number boxes the row of step buttons is for (M-31). `group` goes on the element that holds the boxes
 * and the row, `box(id)` on each box.
 *
 * Only a tap's own focus reliably opens the on-screen keyboard on an iPhone: Safari can ignore the focus that a script
 * gives. So the first tap leaves the box itself without the focus, and the second one is left to the browser. So is the
 * first one while the keyboard is open for another field.
 */
export function useNumberSteps() {
	const [activeId, setActiveId] = useState<string | null>(null);
	/**
	 * The press under way: whether a finger or a pen makes it, and whether its box had no focus before. Null for a click
	 * that no pointer made, such as a screen reader's.
	 */
	const press = useRef<{ isTouch: boolean; isFirst: boolean } | null>(null);
	const cancelLeave = useRef<() => void>(undefined);
	useEffect(
		() => () => {
			cancelLeave.current?.();
			// The line can go before its row does, by its ×
			if (!boxOf(document.activeElement)) releasePlace();
		},
		[]
	);

	// Whether the mouse button is down, which a tap presses too, just before it moves the focus
	const isMouseDown = useRef(false);
	useEffect(() => {
		const down = () => (isMouseDown.current = true);
		const up = () => (isMouseDown.current = false);
		window.addEventListener("mousedown", down, true);
		window.addEventListener("mouseup", up, true);
		return () => {
			window.removeEventListener("mousedown", down, true);
			window.removeEventListener("mouseup", up, true);
		};
	}, []);

	const leave = () => {
		cancelLeave.current?.();
		// By then the next element has the focus. If it is another line's box, that one stays where it is
		const end = () => {
			const box = boxOf(document.activeElement);
			if (!box) {
				flushSync(() => setActiveId(null));
				return releasePlace();
			}
			const restore = holdPlace(box);
			flushSync(() => setActiveId(null));
			restore();
		};
		let timer: ReturnType<typeof setTimeout>;
		const onUp = () => {
			timer = setTimeout(end);
		};
		// The row goes after the click: what the user presses under it would move away otherwise
		if (!isMouseDown.current) onUp();
		else window.addEventListener("mouseup", onUp, { once: true });
		cancelLeave.current = () => {
			window.removeEventListener("mouseup", onUp);
			clearTimeout(timer);
		};
	};

	// The row that comes moves the box that brought it
	const restorePlace = useRef<() => void>(undefined);
	useLayoutEffect(() => {
		if (activeId === null) return;
		restorePlace.current?.();
		restorePlace.current = undefined;
	}, [activeId]);

	return {
		activeId,
		box: (id: string) => ({ data: mark(id) }),
		group: {
			onPointerDown: (e: PointerEvent) => {
				press.current = { isTouch: e.pointerType !== "mouse", isFirst: false };
			},
			onPointerCancel: () => (press.current = null), // it became a scroll, and no click follows
			onMouseDown: (e: MouseEvent) => {
				const box = pressedBox(e.target);
				if (!box || !press.current?.isTouch) return;
				// Not at the pointerdown: for a finger beside the box, the browser can still send the mouse's events to it
				press.current.isFirst = boxOf(document.activeElement) !== box;
				const isOpen = isKeyboardOpen();
				// A label takes the focus from the last field at once, but gives it to its box only at the click
				if (isOpen && !isBox(e.target)) e.preventDefault();
				// The browser moves the focus, and the keyboard stays
				if (isOpen) press.current.isFirst = false;
				if (!press.current.isFirst) return;
				e.preventDefault(); // the browser would focus the box, and open the keyboard
				hold(box);
			},
			onClick: (e: MouseEvent) => {
				const { current } = press;
				const isOnLabel = e.target instanceof Element && !!e.target.closest("label");
				// A label's own click comes before the one it makes on its box, which is of the same press
				if (!isOnLabel || (current?.isTouch && current.isFirst)) press.current = null;
				const box = pressedBox(e.target);
				if (!box) return;
				if (!current) box.focus();
				else if (isOnLabel && current.isTouch && current.isFirst) e.preventDefault(); // it would focus the box
			},
			onKeyDown: (e: KeyboardEvent) => {
				// A physical keyboard types in the box after the first tap too
				const box = isBox(e.target) ? null : boxOf(e.target);
				if (!box || e.key === "Tab" || e.key === "Escape" || e.altKey || e.ctrlKey || e.metaKey)
					return;
				box.focus();
				box.setSelectionRange(box.value.length, box.value.length);
				if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
				// The browser gives the box the text of this key, but not the event that `Input` changes the number at
				e.preventDefault();
				box.dispatchEvent(new window.KeyboardEvent("keydown", { key: e.key, bubbles: true }));
			},
			onFocus: ({ target }: FocusEvent) => {
				const box = boxOf(target);
				if (!box) return;
				cancelLeave.current?.();
				restorePlace.current = holdPlace(box);
				setActiveId(box.dataset[MARK] ?? null);
			},
			onBlur: ({ target, relatedTarget, currentTarget }: FocusEvent) => {
				// Not when the window loses the focus, which comes back to the same element
				if (!isBox(target) && boxOf(target) && document.activeElement !== target)
					target.removeAttribute("tabindex");
				const isKept =
					relatedTarget instanceof Element &&
					currentTarget.contains(relatedTarget) &&
					(!!boxOf(relatedTarget) || !!relatedTarget.closest(".number-steps"));
				if (!isKept) leave();
			},
		},
	};
}

export type NumberStepsState = ReturnType<typeof useNumberSteps>;
