import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";

import { holdPlace, releasePlace } from "./keep-in-place";

/** The attribute that marks a number box, with its id (`Input` renders it from `data`). */
const MARK = "number";
const mark = (id: string): [string, string] => [MARK, id];
const isBox = (element: unknown): element is HTMLInputElement =>
	element instanceof HTMLInputElement && element.dataset[MARK] !== undefined;

/**
 * Which of a group's number boxes the row of step buttons is for, and which one has the on-screen keyboard (M-31). `group`
 * goes on the element that holds the boxes and the row, `box(id)` on each box.
 */
export function useNumberSteps() {
	const [active, setActive] = useState<{ id: string; hasKeyboard: boolean } | null>(null);
	/** How often each box has opened the keyboard: a new number makes a new element. */
	const [openings, setOpenings] = useState<Record<string, number>>({});
	/**
	 * The press under way: whether its box had the focus before, and whether a finger or a pen makes it. Null for a click
	 * that no pointer made, such as a screen reader's.
	 */
	const press = useRef<{ isSecond: boolean; isTouch: boolean } | null>(null);
	const isRefocusing = useRef(false);
	const cancelLeave = useRef<() => void>(undefined);
	useEffect(
		() => () => {
			cancelLeave.current?.();
			// The line can go before its row does, by its ×
			if (!isBox(document.activeElement)) releasePlace();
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
			const box = document.activeElement;
			if (!isBox(box)) {
				flushSync(() => setActive(null));
				return releasePlace();
			}
			const restore = holdPlace(box);
			flushSync(() => setActive(null));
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
	const activeId = active?.id ?? null;
	const restorePlace = useRef<() => void>(undefined);
	useLayoutEffect(() => {
		if (activeId === null) return;
		restorePlace.current?.();
		restorePlace.current = undefined;
	}, [activeId]);

	return {
		activeId,
		box: (id: string) => ({
			data: mark(id),
			// "none" keeps the on-screen keyboard away until the second tap. A physical keyboard types in the box anyway
			inputMode: active?.id === id && active.hasKeyboard ? ("numeric" as const) : ("none" as const),
			elementKey: openings[id] ?? 0,
		}),
		group: {
			onPointerDown: (e: PointerEvent) => {
				press.current = {
					isSecond: isBox(e.target) && e.target === document.activeElement,
					isTouch: e.pointerType !== "mouse",
				};
			},
			onFocus: ({ target }: FocusEvent) => {
				if (isRefocusing.current || !isBox(target)) return;
				cancelLeave.current?.();
				const id = target.dataset[MARK] ?? "";
				restorePlace.current = holdPlace(target);
				setActive((last) => (last?.id === id ? last : { id, hasKeyboard: false }));
			},
			onBlur: ({ relatedTarget, currentTarget }: FocusEvent) => {
				if (isRefocusing.current) return;
				const isKept =
					relatedTarget instanceof Element &&
					currentTarget.contains(relatedTarget) &&
					(isBox(relatedTarget) || !!relatedTarget.closest(".number-steps"));
				if (!isKept) leave();
			},
			onClick: ({ target, currentTarget }: MouseEvent) => {
				const { isSecond, isTouch } = press.current ?? { isSecond: true, isTouch: true };
				// A label's own click comes before the one it makes on its box, which is of the same press
				if (!(target instanceof Element && target.closest("label"))) press.current = null;
				if (!isBox(target)) return;
				if (!isSecond || !isTouch || active?.hasKeyboard) return;
				const id = target.dataset[MARK] ?? "";
				const { selectionStart, selectionEnd } = target;
				isRefocusing.current = true;
				// The browser opens the keyboard only during a tap, as an element gets the focus. Safari on iOS ignores the
				// focus, and the new mode with it, when the element is the one that had the focus last. So a new one takes over
				try {
					flushSync(() => {
						setActive({ id, hasKeyboard: true });
						setOpenings((last) => ({ ...last, [id]: (last[id] ?? 0) + 1 }));
					});
					const box = [...currentTarget.querySelectorAll("input")].find(
						(el) => el.dataset[MARK] === id
					);
					box?.focus();
					box?.setSelectionRange(selectionStart, selectionEnd);
				} finally {
					isRefocusing.current = false;
				}
			},
		},
	};
}

export type NumberStepsState = ReturnType<typeof useNumberSteps>;
