import { useCommit } from "@/contexts/alert";
import type { Menu, ModalView, Toast } from "@/contexts/modal";
import { useId } from "react";

import { ErrorBoundary } from "@/components";
import EntryModal from "@/containers/entry-modal";
import { ProtocolPreview } from "@/containers/protocol-preview";
import ProtocolTargetMenu from "@/containers/protocol-target-menu";
import { findTrackerCell } from "@/utils/tracker-cell";

import { BrokenMenu, Dialog, TOAST_ID, UndoToast } from "./components";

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
	const menu = view.mode === "closed" ? null : view;

	return (
		<>
			{menu && (
				<Dialog
					onClose={closeModal}
					isPending={isPending}
					{...(menu.mode === "entry"
						? {
								"aria-labelledby": titleId,
								opener: findTrackerCell(menu.cell.date, menu.cell.targetId),
							}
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
				</Dialog>
			)}

			{/* Always there, because the open dialog's `aria-owns` points at it */}
			<div id={TOAST_ID}>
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
			</div>
		</>
	);
};

export default Modal;
