import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import type { CellRef } from "@/contexts/modal";
import { updateEntry } from "@/data/entries";
import type { WriteResult } from "@/data/entries";
import { useState } from "react";

import { ChangedWarning } from "@/containers/entry-modal/components";
import { cleanNotes } from "@/containers/entry-modal/entry-modal.utils";

import { NoteBox } from "./note-box";

interface NoteBoxContainerProps {
	cell: CellRef;
	targetName: string;
	/** The stored note as the box opens. */
	note: string;
	write: Commit;
	/** The note was saved, or there was nothing to save. */
	onSaved: (result?: WriteResult) => void;
	onBack: () => void;
}

/** A note that was found instead of the one the text started from. */
interface Conflict {
	note: string;
	isAgain: boolean;
	opener: Element | null;
}

/** Saves only the note, over the one it started from. A newer one asks first (Q-13). */
export const NoteBoxContainer = ({
	cell,
	targetName,
	note: opening,
	write,
	onSaved,
	onBack,
}: NoteBoxContainerProps) => {
	const { cancelOpening } = useModal();
	const [text, setText] = useState(opening);
	const [conflict, setConflict] = useState<Conflict | null>(null);
	// The note as the box opened. Later ones count as changes from elsewhere
	const [base] = useState(opening);

	const save = (warned?: Conflict) => {
		// Before the write: it disables the tick, which then loses the focus
		const opener = warned ? warned.opener : document.activeElement;
		const expected = warned ? warned.note : base;
		const notes = text.trim() ? text : "";
		if (notes === base && !warned) return onSaved(); // nothing to write, so nothing to ask (M-24)
		cancelOpening(); // Edit would open the version before the write
		void write.commit(async () => {
			let newer: string | null = null;
			const result = await updateEntry(cell.date, cell.targetId, (entry) => {
				const stored = entry.notes ?? "";
				if (stored === notes) return null;
				if (stored !== expected) {
					newer = stored;
					return null;
				}
				return { ...entry, notes };
			});
			if (newer !== null) return setConflict({ note: newer, isAgain: !!warned, opener });
			setConflict(null);
			onSaved(result);
		});
	};

	return (
		<>
			<NoteBox
				text={text}
				onChange={(value) => setText(cleanNotes(value))}
				onSave={() => save()}
				onBack={onBack}
			/>
			{conflict && (
				// A new dialog per version, so a second warning is announced like the first, and has the focus on Cancel again
				<ChangedWarning
					key={conflict.note}
					targetName={targetName}
					date={cell.date}
					part="notes"
					isGone={!conflict.note}
					isAgain={conflict.isAgain}
					isEmptied={!text.trim()}
					onOverwrite={() => save(conflict)}
					onCancel={() => setConflict(null)}
					opener={conflict.opener}
					isPending={write.isPending}
				/>
			)}
		</>
	);
};
