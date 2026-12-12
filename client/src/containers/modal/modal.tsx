import { useCommit } from "@/contexts/alert";
import type { DeletedEntry, ModalData, ModalMode } from "@/contexts/modal";
import type { PublicProtocol } from "@workout-optimizer/shared";
import { useEffect, useId, useState } from "react";

import { ALERT_ID } from "@/containers/alert/alert";
import EntryModal from "@/containers/entry-modal";
import type { EntryCell } from "@/containers/entry-modal/entry-modal";
import { ProtocolPreview } from "@/containers/protocol-preview";
import ProtocolTargetMenu from "@/containers/protocol-target-menu";
import type { ProtocolTargetMenuData } from "@/containers/protocol-target-menu/protocol-target-menu.container";

import { DeletedToast, PickBanner, ReplaceConfirm } from "./components";

import "./modal.scss";

/*************************************************
 * Container for menus; state not persisted
 * Fills page (pos. fixed)
 * Content wrapper: centered, not scrollable
 * Content: no assumptions
 * Also shows, outside the dialog, Duplicate's pick banner and confirmation, and the Delete toast
 *************************************************/

// The dialog's name where the menu has no heading of its own to point at
const LABELS: Record<Exclude<ModalMode, "entry">, string> = {
	"protocol-target": "Target",
	protocol: "Protocol",
};

export interface ModalProps {
	mode: ModalMode | null;
	data: ModalData;
	isOpen: boolean;
	closeModal: () => void;
	picking: ModalData | null;
	confirming: ModalData | null;
	cancelPicking: () => void;
	confirmReplace: () => void;
	cancelReplace: () => void;
	deleted: DeletedEntry | null;
	undoDelete: (deleted: DeletedEntry) => void;
	isUndoing: boolean;
	dismissDeleted: (deleted: DeletedEntry) => void;
}

const Modal = ({
	mode,
	data,
	isOpen,
	closeModal,
	picking,
	confirming,
	cancelPicking,
	confirmReplace,
	cancelReplace,
	deleted,
	undoDelete,
	isUndoing,
	dismissDeleted,
}: ModalProps) => {
	const titleId = useId();
	// The save of the menu in the dialog. It's here because a click outside the dialog is blocked while it runs
	const { isPending: isSaving, commit } = useCommit();
	// The toast can show over a dialog, and one's write decides what becomes of the other (a Delete replaces the toast),
	// so a write of either blocks both
	const isPending = isSaving || isUndoing;
	// The menu has a dialog of its own open. The alert then belongs to that one: an element can have only one owner
	const [isCovered, setIsCovered] = useState(false);

	// Escape cancels the pick mode (D-1); while the confirmation shows, it cancels that instead (AskDialog, D-3)
	useEffect(() => {
		if (!picking || confirming) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") cancelPicking();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [picking, confirming, cancelPicking]);

	// The data differs by mode (ModalData is loose); each menu's data type is documented where it is declared, and the
	// code that opens the modal in that mode builds it, so the casts below only name what the mode guarantees.
	const name =
		mode === "entry"
			? { "aria-labelledby": titleId }
			: { "aria-label": mode ? LABELS[mode] : undefined };

	return (
		<>
			{isOpen && (
				<div className="modal">
					<div className="modal__bg" onClick={isPending ? undefined : closeModal}></div>
					<div
						className="modal__card"
						role="dialog"
						aria-modal="true"
						aria-owns={isCovered ? undefined : ALERT_ID}
						tabIndex={-1}
						{...name}
					>
						{mode === "entry" && (
							<EntryModal
								cellData={data as EntryCell}
								titleId={titleId}
								closeModal={closeModal}
								isPending={isPending}
								commit={commit}
								setIsCovered={setIsCovered}
							/>
						)}
						{mode === "protocol-target" && (
							<ProtocolTargetMenu
								data={data as ProtocolTargetMenuData}
								closeModal={closeModal}
								isPending={isPending}
								commit={commit}
							/>
						)}
						{mode === "protocol" && (
							<ProtocolPreview
								protocol={data as PublicProtocol}
								isPending={isPending}
								commit={commit}
							/>
						)}
					</div>
				</div>
			)}

			{picking && !confirming && <PickBanner onCancel={cancelPicking} />}
			{confirming && (
				<ReplaceConfirm
					cell={confirming as EntryCell}
					onContinue={confirmReplace}
					onCancel={cancelReplace}
					isPending={isPending}
				/>
			)}
			{deleted && (
				<DeletedToast
					key={`${deleted.entry.date}:${deleted.entry.targetId}`}
					deleted={deleted}
					onUndo={() => undoDelete(deleted)}
					onDismiss={dismissDeleted}
					isPending={isPending}
					isUndoing={isUndoing}
				/>
			)}
		</>
	);
};

export default Modal;
