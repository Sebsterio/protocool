import type { DeletedEntry } from "@/contexts/modal";
import { useEffect, useLayoutEffect, useRef } from "react";

import { Fieldset } from "@/components";

/** How long the Delete toast stays unless dismissed (M-17). */
export const TOAST_MS = 10_000;

interface DeletedToastProps {
	deleted: DeletedEntry;
	onUndo: () => void;
	/** A stable function: a new one restarts the timer. */
	onDismiss: (deleted: DeletedEntry) => void;
	/** A write is under way, here or in the dialog under the toast: the buttons are blocked. */
	isPending: boolean;
	/** The write is this toast's Undo. */
	isUndoing: boolean;
}

// After Delete (M-17): what was deleted, with Undo, which writes the entry back, and Dismiss. It closes by itself, but
// not during an Undo: if that fails, the toast is usable again, for its whole time. An Undo that was overtaken wrote
// nothing, and the toast says so, also for its whole time.
export const DeletedToast = ({
	deleted,
	onUndo,
	onDismiss,
	isPending,
	isUndoing,
}: DeletedToastProps) => {
	useEffect(() => {
		if (isUndoing) return;
		const timer = setTimeout(() => onDismiss(deleted), TOAST_MS);
		return () => clearTimeout(timer);
	}, [deleted, onDismiss, isUndoing]);

	// The Undo button is gone then, so the focus it had goes to Dismiss
	const { isOvertaken } = deleted;
	const dismiss = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		if (isOvertaken && !isPending && document.activeElement === document.body)
			dismiss.current?.focus();
	}, [isOvertaken, isPending]);

	return (
		<div className="toast" role="status">
			<p className="toast__text">
				{deleted.summary}
				{isOvertaken &&
					" Undo restored nothing: it was changed in another tab or on another device after that."}
			</p>
			<div className="toast__actions">
				<Fieldset disabled={isPending}>
					{!isOvertaken && (
						<button type="button" className="button" onClick={onUndo}>
							Undo
						</button>
					)}
					<button
						type="button"
						className="button"
						ref={dismiss}
						onClick={() => onDismiss(deleted)}
					>
						Dismiss
					</button>
				</Fieldset>
			</div>
		</div>
	);
};
