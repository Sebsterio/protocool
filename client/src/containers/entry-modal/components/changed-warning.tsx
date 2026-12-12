import type { EntryStamp } from "@/data/entries";

import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";

interface ChangedWarningProps {
	targetName: string;
	date: string;
	/** The version the warning is about: Overwrite replaces this one and no other. */
	stamp: EntryStamp;
	/** The entry changed once more while the previous warning was open. */
	isAgain: boolean;
	onOverwrite: () => void;
	onCancel: () => void;
	/** What had the focus when the action was taken: it gets it back. */
	opener: Element | null;
	isPending: boolean;
}

// The entry changed elsewhere after the modal opened (M-24). Cancel returns to the modal, with the edits kept
export const ChangedWarning = ({
	targetName,
	date,
	stamp,
	isAgain,
	onOverwrite,
	onCancel,
	opener,
	isPending,
}: ChangedWarningProps) => {
	const isGone = !stamp || stamp.deleted;
	return (
		<AskDialog
			title="Overwrite the newer version?"
			choices={[{ label: "Overwrite", onChoose: onOverwrite }]}
			onCancel={onCancel}
			opener={opener}
			isPending={isPending}
		>
			<p>
				{targetName} on {fromLocalDate(date).toDateString()} was{" "}
				{isGone ? "deleted" : isAgain ? "changed again" : "changed"} in another tab or on another
				device. Nothing has been saved yet. Overwrite replaces that version with yours, and Cancel
				returns to your edits.
			</p>
		</AskDialog>
	);
};
