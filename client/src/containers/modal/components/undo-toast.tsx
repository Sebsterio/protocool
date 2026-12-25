import type { Toast } from "@/contexts/modal";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent } from "react";

import { Fieldset } from "@/components";
import { focusFirst } from "@/utils/focus";

/** How long the toast stays unless dismissed (M-17). It starts over when the mouse or the keyboard leaves the toast. */
export const TOAST_MS = 10_000;

/** The toast's wrapper. Like the alert, it is named in the open dialog's `aria-owns`. */
export const TOAST_ID = "toast";

interface UndoToastProps {
	toast: Toast;
	onUndo: () => void;
	/** A stable function: a new one restarts the timer. */
	onDismiss: (toast: Toast) => void;
	/** A write is under way, here or in the dialog under the toast: the buttons are blocked. */
	isPending: boolean;
	/** The write is this toast's Undo. */
	isUndoing: boolean;
}

// What a write did, such as the Entry modal's edits (M-28), a deletion (M-17) or a copy (D-7), with Undo, which restores the
// cells (unless nothing was written), and Dismiss. It closes by itself, but not during an Undo: if that fails, the toast is
// usable again, for its whole time. An Undo that was overtaken wrote nothing, and the toast says so, also for its whole
// time.
export const UndoToast = ({ toast, onUndo, onDismiss, isPending, isUndoing }: UndoToastProps) => {
	const [isHovered, setHovered] = useState(false);
	const [isFocused, setFocused] = useState(false);
	const isHeld = isHovered || isFocused;
	useEffect(() => {
		if (isUndoing || isHeld) return;
		const timer = setTimeout(() => onDismiss(toast), TOAST_MS);
		return () => clearTimeout(timer);
	}, [toast, onDismiss, isUndoing, isHeld]);

	// The Undo button is gone then, so the focus it had goes to Dismiss
	const { text, undo, isOvertaken } = toast;
	const dismiss = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		if (isOvertaken && !isPending && document.activeElement === document.body)
			dismiss.current?.focus();
	}, [isOvertaken, isPending]);

	// The last focus was in the toast. A button that is blocked or removed loses it without a next element, so that still
	// counts
	const hadFocus = useRef(false);
	const cameFrom = useRef<EventTarget | null>(null);
	const keepFocus = (e: FocusEvent<HTMLElement>) => {
		hadFocus.current = true;
		// Not after a click, which would keep it there for good
		setFocused(e.target.matches(":focus-visible"));
		const from = e.relatedTarget;
		if (from && !e.currentTarget.contains(from)) cameFrom.current = from;
	};
	const leaveFocus = (e: FocusEvent<HTMLElement>) => {
		if (!e.relatedTarget || e.currentTarget.contains(e.relatedTarget)) return;
		hadFocus.current = false;
		setFocused(false);
	};
	// When the toast goes, the focus returns to where it came from, or else to the open dialog, or else to the page. The
	// page can't take it while a dialog is open
	useEffect(
		() => () => {
			if (!hadFocus.current || document.activeElement !== document.body) return;
			const dialog = document.querySelector(`[aria-owns~="${TOAST_ID}"]`);
			focusFirst(
				[cameFrom.current, dialog, document.querySelector("main")].filter(
					(element) => element instanceof HTMLElement
				)
			);
		},
		[]
	);

	return (
		<div
			className="toast"
			role="status"
			onFocus={keepFocus}
			onBlur={leaveFocus}
			onPointerEnter={(e) => setHovered(e.pointerType === "mouse")}
			onPointerLeave={() => setHovered(false)}
		>
			<p className="toast__text">
				{text}
				{isOvertaken &&
					" Undo restored nothing: the entry has changed since in another tab or on another device."}
			</p>
			<div className="toast__actions">
				<Fieldset disabled={isPending}>
					{undo && !isOvertaken && (
						<button type="button" className="button button--primary" onClick={onUndo}>
							Undo
						</button>
					)}
					<button type="button" className="button" ref={dismiss} onClick={() => onDismiss(toast)}>
						Dismiss
					</button>
				</Fieldset>
			</div>
		</div>
	);
};
