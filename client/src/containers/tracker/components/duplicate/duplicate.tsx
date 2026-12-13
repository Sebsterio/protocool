import type { OpenedCell } from "@/contexts/modal";
import { useEffect } from "react";

import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";

// Duplicate's pick mode (D-1): a banner over the tracker while the next cell clicked becomes the destination. Escape
// cancels too; while the confirmation shows instead, it cancels that (AskDialog, D-3)
export const PickBanner = ({ onCancel }: { onCancel: () => void }) => {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onCancel();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onCancel]);

	return (
		<div className="pick-banner" role="status">
			<span>Pick a day to copy to</span>
			<button type="button" className="button" onClick={onCancel}>
				Cancel
			</button>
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
