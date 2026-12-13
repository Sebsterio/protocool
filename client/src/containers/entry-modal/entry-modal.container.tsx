import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { OpenedCell } from "@/contexts/modal";
import { deleteEntry, saveEntry } from "@/data/entries";
import type { EntryStamp } from "@/data/entries";
import { isEmptyEntry } from "@/data/entry-utils";
import type { EntryCopy } from "@/data/entry-utils";
import type { EntryData } from "@workout-optimizer/shared";
import { useLayoutEffect, useState } from "react";

import { ChangedWarning } from "./components";
import EntryModal from "./entry-modal";
import { deletedSummary, skippedSummary } from "./entry-modal.utils";

interface EntryModalContainerProps extends Commit {
	/** The cell as its click found it: the version and the target the modal keeps working from. */
	cell: OpenedCell;
	/** Duplicate: the copy of the source's saved entry, which the modal opens on instead (D-2). */
	draft?: EntryCopy;
	titleId?: string;
	closeModal: () => void;
	/** Told whether a dialog of this menu is open above it. */
	setIsCovered: (isCovered: boolean) => void;
}

/** A save, and what follows it: closing the modal, or Duplicate's pick (D-5). */
interface Save {
	data: EntryData;
	next: "close" | "pick";
}

/** A save that found another version in the cell (M-24): Overwrite repeats it over that one. */
interface Conflict extends Save {
	stamp: EntryStamp;
	isAgain: boolean;
	opener: Element | null;
}

// The modal saves through the data layer, one entry per target and date. Each action writes first and moves on once that
// has committed: it closes the modal, shows the toast (M-17, D-6) or starts Duplicate's pick from what was saved (D-5).
// A failed write rejects before that, so the modal and its draft stay. Everything that saves goes through `save`, which
// asks first when the cell no longer holds the version the modal opened on (M-24); Delete never asks (M-17).
const EntryModalContainer = ({
	cell,
	draft,
	titleId,
	closeModal,
	isPending,
	commit,
	setIsCovered,
}: EntryModalContainerProps) => {
	const { startPicking, showToast } = useModal();
	const { date, target, stamp: openedStamp } = cell;
	const [conflict, setConflict] = useState<Conflict | null>(null);

	const isWarning = !!conflict;
	// A layout effect: the alert changes owner before anyone can see or read both dialogs
	useLayoutEffect(() => {
		if (!isWarning) return;
		setIsCovered(true);
		return () => setIsCovered(false);
	}, [isWarning, setIsCovered]);

	// Saves over the version the modal opened on, or over the one a warning was about. An entry emptied on screen has
	// nothing to copy: saving it deletes it (M-22), and Duplicate then closes the modal like Save
	const save = ({ data, next }: Save, warned?: Conflict) => {
		// Before the write: it disables the button, which then loses the focus
		const opener = warned ? warned.opener : document.activeElement;
		return commit(async () => {
			const expected = warned ? warned.stamp : openedStamp;
			const result = await saveEntry(date, target.id, data, expected);
			if (result.status === "changed")
				setConflict({ data, next, stamp: result.stamp, isAgain: !!warned, opener });
			else {
				closeModal();
				// Whichever button saved the copy. What Undo puts back is what this write really replaced (D-6)
				if (draft?.skipped.length)
					showToast({
						date,
						targetId: target.id,
						text: skippedSummary(target, date, draft.skipped),
						undo:
							result.status === "written"
								? { entry: result.replaced ?? null, stamp: result.stamp }
								: undefined,
					});
				// This render's `startPicking` is the one of the Tracker that showed the click. If the user left that page
				// meanwhile, it does nothing (D-1)
				if (next === "pick" && result.status === "written" && !result.stamp.deleted)
					startPicking?.({ ...cell, entry: data, stamp: result.stamp });
			}
		});
	};

	const handleDelete = () =>
		commit(async () => {
			const deletion = await deleteEntry(date, target.id);
			closeModal();
			if (deletion)
				showToast({
					date,
					targetId: target.id,
					text: deletedSummary(target, deletion.entry),
					undo: deletion,
				});
		});

	return (
		<>
			<EntryModal
				cell={cell}
				draft={draft}
				titleId={titleId}
				isPending={isPending}
				isCovered={isWarning}
				saveEntry={(data) => save({ data, next: "close" })}
				deleteEntry={handleDelete}
				duplicateEntry={(data) => save({ data, next: "pick" })}
				closeModal={closeModal}
			/>
			{conflict && (
				// A new dialog per version, so a second warning is announced like the first, and has the focus on Cancel again
				<ChangedWarning
					key={conflict.stamp?.hlc}
					targetName={target.name}
					date={date}
					stamp={conflict.stamp}
					isAgain={conflict.isAgain}
					isDeletion={isEmptyEntry(conflict.data)}
					onOverwrite={() => save(conflict, conflict)}
					onCancel={() => setConflict(null)}
					opener={conflict.opener}
					isPending={isPending}
				/>
			)}
		</>
	);
};

export default EntryModalContainer;
