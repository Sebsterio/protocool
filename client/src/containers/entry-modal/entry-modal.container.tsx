import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import { saveEntry } from "@/data/entries";
import { isEmptyEntry } from "@/data/entry-utils";
import type { EntryData } from "@workout-optimizer/shared";

import EntryModal from "./entry-modal";
import type { EntryCell } from "./entry-modal";
import { deletedSummary } from "./entry-modal.utils";

interface EntryModalContainerProps extends Commit {
	cellData: EntryCell;
	titleId?: string;
	closeModal: () => void;
}

// The modal saves through the data layer, one entry per target and date. Each action writes first and moves on once that
// has committed: it closes the modal, shows Delete's toast (M-17) or starts Duplicate's pick from what was saved (D-5).
// A failed write rejects before that, so the modal and its draft stay.
const EntryModalContainer = ({
	cellData,
	titleId,
	closeModal,
	isPending,
	commit,
}: EntryModalContainerProps) => {
	const { startDuplicate, showDeleted } = useModal();
	const { date, dateOffset, target, entry } = cellData;

	const save = (data: EntryData) =>
		commit(async () => {
			await saveEntry(date, target.id, data);
			closeModal();
		});

	const deleteEntry = () =>
		commit(async () => {
			await saveEntry(date, target.id, null);
			closeModal();
			if (entry) showDeleted({ entry, summary: deletedSummary(target, entry) });
		});

	// An entry emptied on screen has nothing to copy: saving it deletes it (M-22), and the modal closes like Save
	const duplicateEntry = (data: EntryData) =>
		commit(async () => {
			await saveEntry(date, target.id, data);
			if (isEmptyEntry(data)) closeModal();
			else startDuplicate({ date, dateOffset, target, entry: data });
		});

	return (
		<EntryModal
			cellData={cellData}
			titleId={titleId}
			isPending={isPending}
			saveEntry={save}
			deleteEntry={deleteEntry}
			duplicateEntry={duplicateEntry}
			closeModal={closeModal}
		/>
	);
};

export default EntryModalContainer;
