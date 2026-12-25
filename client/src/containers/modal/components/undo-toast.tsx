import type { Toast } from "@/contexts/modal";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent } from "react";

import { Fieldset } from "@/components";
import { announce } from "@/utils/announce";
import { focusFirst } from "@/utils/focus";
import { isUndoPress, undoKeyName } from "@/utils/undo-key";

/** How long the toast stays unless dismissed (M-17). It starts over when the mouse or the keyboard leaves the toast. */
export const TOAST_MS = 10_000;

/** The toast's wrapper. Like the alert, it is named in the open dialog's `aria-owns`. */
export const TOAST_ID = "toast";

interface UndoToastProps {
	toast: Toast;
	onUndo: () => void;
	/** A stable function: a new one restarts the timer. */
	onDismiss: (toast: Toast) => void;
	/** A write is under way, here, in the dialog under the toast or in the quick bar: the buttons are blocked. */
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
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!isHeld) return;
		// A button that is blocked or removed takes its blur and its pointerleave with it. The next focus or mouse move tells
		const leave = (e: Event) => {
			if (!(e.target instanceof Node) || root.current?.contains(e.target)) return;
			if (e.type === "focusin") setFocused(false);
			else setHovered(false);
		};
		document.addEventListener("focusin", leave);
		document.addEventListener("pointerover", leave);
		return () => {
			document.removeEventListener("focusin", leave);
			document.removeEventListener("pointerover", leave);
		};
	}, [isHeld]);
	useEffect(() => {
		if (isUndoing || isHeld) return;
		const timer = setTimeout(() => onDismiss(toast), TOAST_MS);
		return () => clearTimeout(timer);
	}, [toast, onDismiss, isUndoing, isHeld]);

	const { text, undo, isOvertaken } = toast;
	const canUndo = !!undo && !isOvertaken;
	// From the page, Tab takes too long to reach the button before the toast closes (M-17)
	useEffect(() => {
		if (!canUndo || isPending) return;
		const onKeyDown = (e: KeyboardEvent) => {
			// In a dialog the browser's own Ctrl+Z takes back the typing, also after the focus has left the field
			if (!isUndoPress(e) || document.querySelector(".modal")) return;
			e.preventDefault();
			onUndo();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [canUndo, isPending, onUndo]);

	// `innerText` is without the shortcut where that is hidden; jsdom has none
	const message = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		const p = message.current;
		if (p) announce(p.innerText ?? p.textContent);
	}, [toast]);

	// The Undo button is gone then, so the focus it had goes to Dismiss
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
		// The active element stays in it when only the window lost the focus
		const stays = [e.relatedTarget, document.activeElement].some((el) =>
			e.currentTarget.contains(el)
		);
		if (stays) return;
		setFocused(false);
		if (e.relatedTarget) hadFocus.current = false;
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
			ref={root}
			className="toast"
			role="status"
			aria-live="off" // `announce` does it
			onFocus={keepFocus}
			onBlur={leaveFocus}
			onPointerEnter={(e) => setHovered(e.pointerType === "mouse")}
			onPointerLeave={() => setHovered(false)}
		>
			<p className="toast__text" ref={message}>
				{text}
				{isOvertaken &&
					" Undo restored nothing: the entry has changed since in another tab or on another device."}
				{canUndo && <span className="toast__key"> {undoKeyName()} undoes it.</span>}
			</p>
			<div className="toast__actions">
				<Fieldset disabled={isPending}>
					{canUndo && (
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
