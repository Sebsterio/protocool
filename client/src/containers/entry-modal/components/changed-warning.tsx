import { useLayoutEffect, useRef } from "react";

import { AskDialog } from "@/containers/modal/components";
import { fromLocalDate } from "@/utils/date";

/**
 * How long the choices ignore presses after a warning appears. The second tap of a double tap would otherwise accept a
 * warning that nobody has read, when the first one opened it under the finger.
 */
export const GUARD_MS = 500;

interface ChangedWarningProps {
	targetName: string;
	date: string;
	/** What was edited: the lines or the note. */
	part: "details" | "notes";
	/** The other version of it is empty. */
	isGone: boolean;
	/** It changed once more while the previous warning was open. */
	isAgain: boolean;
	/** The user has emptied it, so Overwrite deletes the other version. */
	isEmptied: boolean;
	onOverwrite: () => void;
	/** Drops the edit. The quick bar's note box doesn't offer it (Q-13). */
	onUseNewer?: () => void;
	onCancel: () => void;
	/** What had the focus when the edit was to be saved: it gets it back. */
	opener: Element | null;
	isPending: boolean;
}

// The part that the user is editing changed elsewhere (M-24). Cancel returns to the edit
export const ChangedWarning = ({
	targetName,
	date,
	part,
	isGone,
	isAgain,
	isEmptied,
	onOverwrite,
	onUseNewer,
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
	const guarded = (choose: () => void) => () => {
		if (shownAt.current !== null && performance.now() - shownAt.current >= GUARD_MS) choose();
	};
	const isNote = part === "notes";

	return (
		<AskDialog
			title="Overwrite the newer version?"
			choices={[
				{ label: "Overwrite", onChoose: guarded(onOverwrite) },
				...(onUseNewer ? [{ label: "Use the newer one", onChoose: guarded(onUseNewer) }] : []),
			]}
			onCancel={onCancel}
			opener={opener}
			isPending={isPending}
		>
			<p>
				The {isNote ? "note" : "lines"} of {targetName} on {fromLocalDate(date).toDateString()}{" "}
				{isNote ? "was" : "were"} {isGone ? "deleted" : isAgain ? "changed again" : "changed"} in
				another tab or on another device. Your edit of {isNote ? "it" : "them"} isn&apos;t saved.{" "}
				{isEmptied
					? `You left ${isNote ? "the note empty" : "no lines"}, so Overwrite deletes that version.`
					: "Overwrite replaces that version with yours."}{" "}
				{onUseNewer && "Use the newer one drops your edit. "}
				Cancel returns to your edit.
			</p>
		</AskDialog>
	);
};
