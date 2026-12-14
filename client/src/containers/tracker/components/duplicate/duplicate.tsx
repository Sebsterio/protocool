import type { OpenedCell } from "@/contexts/modal";
import { useLayoutEffect } from "react";

import { Fieldset } from "@/components";
import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";

interface PickBannerProps {
	onCancel: () => void;
	/**
	 * The toast's Undo is being written. Cancelling reopens the source, which ends the toast when it is about that cell: if
	 * the write then failed, what Undo restores would be lost.
	 */
	isPending: boolean;
}

// Duplicate's pick mode (D-1): a banner over the tracker while the next cell clicked becomes the destination. Escape
// cancels too; while the confirmation shows instead, it cancels that (AskDialog, D-3)
export const PickBanner = ({ onCancel, isPending }: PickBannerProps) => {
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
			<span>Pick a day to copy to</span>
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
	onContinue: () => void;
	onCancel: () => void;
	/** The toast's Undo is being written. */
	isPending: boolean;
}

// The destination already holds an entry (D-3): Continue opens the copy, whose Save replaces it; Cancel leaves it be
export const ReplaceConfirm = ({ cell, onContinue, onCancel, isPending }: ReplaceConfirmProps) => (
	<AskDialog
		title="Replace the entry?"
		choices={[{ label: "Continue", onChoose: onContinue }]}
		onCancel={onCancel}
		isPending={isPending}
	>
		<p>
			{cell.target.name} on {fromLocalDate(cell.date).toDateString()} already has an entry. Saving
			the copy replaces it.
		</p>
	</AskDialog>
);
