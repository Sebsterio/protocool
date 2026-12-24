import type { OpenedCell } from "@/contexts/modal";
import { useLayoutEffect } from "react";

import { Fieldset } from "@/components";
import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";
import { findTrackerCell } from "@/utils/tracker-cell";

interface PickBannerProps {
	text: string;
	onCancel: () => void;
	/**
	 * The picked copy or the toast's Undo is being written. During an Undo, cancelling reopens the source, which ends the toast when it is about that cell: if
	 * the write then failed, what Undo restores would be lost.
	 */
	isPending: boolean;
}

// The pick mode of Duplicate and Move (D-1, D-8): a banner over the tracker while the next cell clicked becomes the destination. Escape
// cancels too; while the confirmation shows instead, it cancels that (AskDialog, D-3)
export const PickBanner = ({ text, onCancel, isPending }: PickBannerProps) => {
	// A layout effect: Escape works as soon as the banner shows
	useLayoutEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			// Not a held key, which has just cancelled the confirmation
			if (e.key === "Escape" && !e.repeat && !isPending) onCancel();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onCancel, isPending]);

	return (
		<div className="pick-banner" role="status">
			<span>{text}</span>
			<Fieldset disabled={isPending}>
				<button type="button" className="button" onClick={onCancel}>
					Cancel
				</button>
			</Fieldset>
		</div>
	);
};

interface ReplaceConfirmProps {
	cell: OpenedCell;
	/** What Replace does at once (D-7, D-8). Without it, Continue opens the copy in the modal (D-3). */
	action?: "duplicate" | "move";
	/** The entry has changed since the last question. */
	isAgain?: boolean;
	onContinue: () => void;
	onCancel: () => void;
	/** The replacement or the toast's Undo is being written. */
	isPending: boolean;
}

// The destination already holds an entry (D-3); Cancel leaves it be
export const ReplaceConfirm = ({
	cell,
	action,
	isAgain,
	onContinue,
	onCancel,
	isPending,
}: ReplaceConfirmProps) => (
	<AskDialog
		title="Replace the entry?"
		choices={[{ label: action ? "Replace" : "Continue", onChoose: onContinue }]}
		onCancel={onCancel}
		opener={findTrackerCell(cell.date, cell.targetId)}
		isPending={isPending}
	>
		<p>
			{cell.target.name} on {fromLocalDate(cell.date).toDateString()}{" "}
			{isAgain ? "has changed since you were asked." : "already has an entry."}{" "}
			{action === "move" ? "Moving" : action ? "Copying" : "Saving the copy"} here replaces it.
		</p>
	</AskDialog>
);
