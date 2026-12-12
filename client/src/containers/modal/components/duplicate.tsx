import type { EntryCell } from "@/containers/entry-modal/entry-modal";
import { fromLocalDate } from "@/utils/date";

import { AskDialog } from "./ask-dialog";

// Duplicate's pick mode (D-1): a banner over the tracker while the next cell clicked becomes the destination
export const PickBanner = ({ onCancel }: { onCancel: () => void }) => (
	<div className="pick-banner" role="status">
		<span>Pick a day to copy to</span>
		<button type="button" className="button" onClick={onCancel}>
			Cancel
		</button>
	</div>
);

interface ReplaceConfirmProps {
	cell: EntryCell;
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
