import type { Commit } from "@/contexts/alert";
import type { EntryResume, OpenedCell } from "@/contexts/modal";
import type { EntryLevel } from "@app/shared";
import { useLayoutEffect, useRef, useState } from "react";

import { ChangedWarning, SaveFailed } from "./components";
import EntryModal from "./entry-modal";
import { dayOf, doneOn } from "./entry-modal.utils";
import { useEntryDraft } from "./use-entry-draft";
import { useLevelDraft } from "./use-level-draft";

interface EntryModalContainerProps extends Commit {
	/** The cell as its click found it: the entry and the target that the modal starts from. */
	cell: OpenedCell;
	/** The modal returns after a cancelled pick (D-1). */
	resume?: EntryResume;
	titleId?: string;
	closeModal: () => void;
	/** Sets what Escape, a press outside and Back do. */
	setMenuClose: (close: (() => void) | null) => void;
}

// The modal stores every edit by itself (M-30). Closing it, and starting a pick, first store the rest and ask when that isn't
// possible: another version is there (M-24), or the write failed.
const EntryModalContainer = ({
	cell,
	resume,
	titleId,
	closeModal,
	setMenuClose,
	isPending,
	commit,
}: EntryModalContainerProps) => {
	const { date, target } = cell;
	const day = dayOf(date);
	// The switch starts at Logging each time the modal opens (M-13)
	const [logging, setLogging] = useState(true);
	const done = doneOn(day, logging);
	const typedLevel = useRef<() => EntryLevel | undefined>(() => undefined);
	const entryDraft = useEntryDraft({ cell, resume, closeModal, typedLevel, isPending, commit });
	const { draft, question, close } = entryDraft;
	const levelDraft = useLevelDraft(target, draft.level, done);

	useLayoutEffect(() => {
		typedLevel.current = levelDraft.customLevel;
		setMenuClose(() => close());
		return () => setMenuClose(null);
	});

	return (
		<>
			<EntryModal
				cell={cell}
				day={day}
				titleId={titleId}
				isPending={isPending}
				entryDraft={entryDraft}
				levelDraft={levelDraft}
				logging={logging}
				setLogging={setLogging}
				done={done}
			/>
			{question?.kind === "changed" && (
				// A new dialog per question, so a second one is announced like the first, and has the focus on Cancel again
				<ChangedWarning
					key={question.id}
					targetName={target.name}
					date={date}
					part={question.part}
					isGone={!question.version[question.part].length}
					isAgain={question.isAgain}
					isEmptied={!hasContent(question.part, draft)}
					onOverwrite={() => entryDraft.overwrite(question)}
					onUseNewer={() => entryDraft.takeNewer(question)}
					onCancel={entryDraft.cancelQuestion}
					opener={question.opener}
					isPending={isPending}
				/>
			)}
			{question?.kind === "failed" && (
				<SaveFailed
					message={question.message}
					onRetry={() => entryDraft.retryClosing(question)}
					onCloseAnyway={entryDraft.closeAnyway}
					onCancel={entryDraft.cancelQuestion}
					opener={question.opener}
					isPending={isPending}
				/>
			)}
		</>
	);
};

const hasContent = (part: "details" | "notes", draft: { rows: unknown[]; notes: string }) =>
	part === "details" ? draft.rows.length > 0 : !!draft.notes.trim();

export default EntryModalContainer;
