import { useEffect, useRef, useState } from "react";
import type { FocusEvent, MouseEvent, PointerEvent } from "react";
import { flushSync } from "react-dom";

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
	/** The press under way: whether its box had the focus before, and whether a finger or a pen makes it. */
	const press = useRef({ isSecond: false, isTouch: false });
	const isRefocusing = useRef(false);
	const cancelLeave = useRef<() => void>(undefined);
	useEffect(() => () => cancelLeave.current?.(), []);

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
		if (!isMouseDown.current) return setActive(null);
		// The row goes after the click: what the user presses under it would move away otherwise
		let timer: ReturnType<typeof setTimeout>;
		const onUp = () => {
			timer = setTimeout(() => setActive(null));
		};
		window.addEventListener("mouseup", onUp, { once: true });
		cancelLeave.current = () => {
			window.removeEventListener("mouseup", onUp);
			clearTimeout(timer);
		};
	};

	return {
		activeId: active?.id ?? null,
		box: (id: string) => ({
			data: mark(id),
			// "none" keeps the on-screen keyboard away until the second tap. A physical keyboard types in the box anyway
			inputMode: active?.id === id && active.hasKeyboard ? ("numeric" as const) : ("none" as const),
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
			onClick: ({ target }: MouseEvent) => {
				const { isSecond, isTouch } = press.current;
				if (!isBox(target) || !isSecond || !isTouch || active?.hasKeyboard) return;
				// The browser looks at the mode only as the box gets the focus, and opens the keyboard only during a tap
				flushSync(() => setActive({ id: target.dataset[MARK] ?? "", hasKeyboard: true }));
				isRefocusing.current = true;
				target.blur();
				target.focus();
				isRefocusing.current = false;
			},
		},
	};
}

export type NumberStepsState = ReturnType<typeof useNumberSteps>;
