import { useCommit } from "@/contexts/alert";
import type { Menu, ModalView, Toast } from "@/contexts/modal";
import { useId, useState } from "react";

import { ErrorBoundary } from "@/components";
import { ALERT_ID } from "@/containers/alert/alert";
import EntryModal from "@/containers/entry-modal";
import { ProtocolPreview } from "@/containers/protocol-preview";
import ProtocolTargetMenu from "@/containers/protocol-target-menu";

import { BrokenMenu, UndoToast } from "./components";

import "./modal.scss";

/*************************************************
 * Container for menus; state not persisted
 * Fills page (pos. fixed)
 * Content wrapper: centered, not scrollable
 * Content: no assumptions
 * Also shows the toast, outside the dialog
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
	toast: Toast | null;
	undoToast: (toast: Toast) => void;
	isUndoing: boolean;
	dismissToast: (toast: Toast) => void;
}

const Modal = ({ view, closeModal, toast, undoToast, isUndoing, dismissToast }: ModalProps) => {
	const titleId = useId();
	// The save of the menu in the dialog. It's here because a click outside the dialog is blocked while it runs
	const { isPending: isSaving, commit } = useCommit();
	// The toast can show over a dialog, and one's write decides what becomes of the other (a Delete replaces the toast),
	// so a write of either blocks both
	const isPending = isSaving || isUndoing;
	// The menu has a dialog of its own open. The alert then belongs to that one: an element can have only one owner
	const [isCovered, setIsCovered] = useState(false);

	const menu = view.mode === "closed" ? null : view;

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

			{toast && (
				<UndoToast
					key={`${toast.date}:${toast.targetId}`}
					toast={toast}
					onUndo={() => undoToast(toast)}
					onDismiss={dismissToast}
					isPending={isPending}
					isUndoing={isUndoing}
				/>
			)}
		</>
	);
};

export default Modal;
