import { useLayoutEffect, useRef } from "react";

import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";

/**
 * How long Overwrite ignores presses after a warning appears. The second tap of a double tap would otherwise accept a
 * warning that nobody has read, when the first one opened it under the finger.
 */
export const GUARD_MS = 500;

interface ChangedWarningProps {
	targetName: string;
	date: string;
	/** Only the note is saved, and only its changes count (Q-13). */
	isNote?: boolean;
	/** The version the warning is about is a deletion. */
	isGone: boolean;
	/** The entry changed once more while the previous warning was open. */
	isAgain: boolean;
	/** The action leaves the entry empty, so Overwrite deletes the newer version (M-14, M-22). */
	isDeletion: boolean;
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
	isNote,
	isGone,
	isAgain,
	isDeletion,
	onOverwrite,
	onCancel,
	opener,
	isPending,
}: ChangedWarningProps) => {
	// Each version has a warning of its own (its `key`), so the time starts again with each. The button isn't disabled
	// meanwhile, which would change what is focused and announced. A layout effect: the time starts as the warning shows
	const shownAt = useRef<number | null>(null);
	useLayoutEffect(() => {
		shownAt.current = performance.now();
	}, []);
	const handleOverwrite = () => {
		if (shownAt.current !== null && performance.now() - shownAt.current >= GUARD_MS) onOverwrite();
	};

	return (
		<AskDialog
			title="Overwrite the newer version?"
			choices={[{ label: "Overwrite", onChoose: handleOverwrite }]}
			onCancel={onCancel}
			opener={opener}
			isPending={isPending}
		>
			<p>
				{isNote && "The note of "}
				{targetName} on {fromLocalDate(date).toDateString()} was{" "}
				{isGone ? "deleted" : isAgain ? "changed again" : "changed"} in another tab or on another
				device. Nothing has been saved yet.{" "}
				{isDeletion
					? `You left the ${isNote ? "note" : "entry"} empty, so Overwrite deletes that version.`
					: "Overwrite replaces that version with yours."}{" "}
				Cancel returns to your edits.
			</p>
		</AskDialog>
	);
};
