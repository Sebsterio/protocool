import type { Toast } from "@/contexts/modal";
import { useEffect, useLayoutEffect, useRef } from "react";

import { Fieldset } from "@/components";

/** How long the toast stays unless dismissed (M-17). */
export const TOAST_MS = 10_000;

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

// After Delete, what was deleted (M-17), or after a copy's Save, what it skipped (D-6), with Undo, which restores the cell
// (unless that Save wrote nothing), and Dismiss. It closes by itself, but not during an Undo: if that fails, the toast is
// usable again, for its whole time. An Undo that was overtaken wrote nothing, and the toast says so, also for its whole
// time.
export const UndoToast = ({ toast, onUndo, onDismiss, isPending, isUndoing }: UndoToastProps) => {
	useEffect(() => {
		if (isUndoing) return;
		const timer = setTimeout(() => onDismiss(toast), TOAST_MS);
		return () => clearTimeout(timer);
	}, [toast, onDismiss, isUndoing]);

	// The Undo button is gone then, so the focus it had goes to Dismiss
	const { text, undo, isOvertaken } = toast;
	const dismiss = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		if (isOvertaken && !isPending && document.activeElement === document.body)
			dismiss.current?.focus();
	}, [isOvertaken, isPending]);

	return (
		<div className="toast" role="status">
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
