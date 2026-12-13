import { useCommit } from "@/contexts/alert";
import type { DeletedEntry, Menu, ModalView } from "@/contexts/modal";
import { useEffect, useId, useState } from "react";

import { ErrorBoundary } from "@/components";
import { ALERT_ID } from "@/containers/alert/alert";
import EntryModal from "@/containers/entry-modal";
import { ProtocolPreview } from "@/containers/protocol-preview";
import ProtocolTargetMenu from "@/containers/protocol-target-menu";

import { BrokenMenu, DeletedToast, PickBanner, ReplaceConfirm } from "./components";

import "./modal.scss";

/*************************************************
 * Container for menus; state not persisted
 * Fills page (pos. fixed)
 * Content wrapper: centered, not scrollable
 * Content: no assumptions
 * Also shows, outside the dialog, Duplicate's pick banner and confirmation, and the Delete toast
 *************************************************/

// The dialog's name where the menu has no heading of its own to point at
const LABELS = { "protocol-target": "Target", protocol: "Protocol" };

// What a menu edits or shows. It is the menu's React key, so a draft can't move to another record (ADR 0034, section 3)
const menuKey = (menu: Menu) => {
	switch (menu.mode) {
		case "entry":
			return `entry:${menu.cell.date}:${menu.cell.targetId}`;
		case "protocol-target":
			return `target:${menu.protocolId}:${menu.targetId}`;
		case "protocol":
			return `protocol:${menu.protocol.id}`;
	}
};

export interface ModalProps {
	view: ModalView;
	closeModal: () => void;
	cancelPicking: () => void;
	confirmReplace: () => void;
	cancelReplace: () => void;
	deleted: DeletedEntry | null;
	undoDelete: (deleted: DeletedEntry) => void;
	isUndoing: boolean;
	dismissDeleted: (deleted: DeletedEntry) => void;
}

const Modal = ({
	view,
	closeModal,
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

	const isPicking = view.mode === "picking";

	// Escape cancels the pick mode (D-1); while the confirmation shows, it cancels that instead (AskDialog, D-3)
	useEffect(() => {
		if (!isPicking) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") cancelPicking();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [isPicking, cancelPicking]);

	const menu =
		view.mode === "entry" || view.mode === "protocol-target" || view.mode === "protocol"
			? view
			: null;

	return (
		<>
			{menu && (
				<div className="modal">
					<div className="modal__bg" onClick={isPending ? undefined : closeModal}></div>
					<div
						className="modal__card"
						role="dialog"
						aria-modal="true"
						aria-owns={isCovered ? undefined : ALERT_ID}
						tabIndex={-1}
						{...(menu.mode === "entry"
							? { "aria-labelledby": titleId }
							: { "aria-label": LABELS[menu.mode] })}
					>
						<ErrorBoundary
							key={menuKey(menu)}
							fallback={(retry) => (
								<BrokenMenu
									titleId={titleId}
									onRetry={retry}
									onClose={closeModal}
									isPending={isPending}
								/>
							)}
						>
							{menu.mode === "entry" && (
								<EntryModal
									cell={menu.cell}
									draft={menu.draft}
									titleId={titleId}
									closeModal={closeModal}
									isPending={isPending}
									commit={commit}
									setIsCovered={setIsCovered}
								/>
							)}
							{menu.mode === "protocol-target" && (
								<ProtocolTargetMenu
									protocolId={menu.protocolId}
									targetId={menu.targetId}
									closeModal={closeModal}
									isPending={isPending}
									commit={commit}
								/>
							)}
							{menu.mode === "protocol" && (
								<ProtocolPreview protocol={menu.protocol} isPending={isPending} commit={commit} />
							)}
						</ErrorBoundary>
					</div>
				</div>
			)}

			{isPicking && <PickBanner onCancel={cancelPicking} />}
			{view.mode === "confirming" && (
				<ReplaceConfirm
					cell={view.destination}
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
