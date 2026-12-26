import { useCommit } from "@/contexts/alert";
import type { Menu, ModalView, Toast } from "@/contexts/modal";
import { saveAppearance } from "@/data/appearance";
import { useCallback, useId, useRef } from "react";

import { ErrorBoundary } from "@/components";
import { EntryModal, ProtocolTargetMenu } from "@/containers/pages";
import { ProtocolPreview } from "@/containers/protocol-preview";
import { ANNOUNCER_ID } from "@/utils/announce";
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

// The dialog's name where the menu has no heading of its own to point at. The Entry modal has one, once its code is there
const LABELS = { entry: "Entry", "protocol-target": "Target", protocol: "Protocol" };

// What a menu edits or shows. It is the menu's React key, so a draft can't move to another record (ADR 0034, section 3)
const menuKey = (menu: Menu) => {
	switch (menu.mode) {
		case "entry":
			return `entry:${menu.cell.date}:${menu.cell.targetId}`;
		case "protocol-target":
			return `target:${menu.protocolId}:${menu.targetId}`;
		case "protocol":
			return `protocol:${menu.summary.id}`;
	}
};

export interface ModalProps {
	view: ModalView;
	closeMenu: (menu: Menu) => void;
	toast: Toast | null;
	/** Ctrl+Z takes back what the toast is about. */
	hasUndoKey: boolean;
	undoToast: (toast: Toast) => void;
	isUndoing: boolean;
	/** The Tracker is writing without the dialog, and its toast will replace this one (#422). */
	isQuickWriting: boolean;
	dismissToast: (toast: Toast) => void;
}

const Modal = ({
	view,
	closeMenu,
	toast,
	hasUndoKey,
	undoToast,
	isUndoing,
	isQuickWriting,
	dismissToast,
}: ModalProps) => {
	const titleId = useId();
	// The save of the menu in the dialog. It's here because a click outside the dialog is blocked while it runs
	const { isPending: isSaving, commit } = useCommit();
	// The toast can show over a dialog, and one's write decides what becomes of the other (a Delete replaces the toast),
	// so a write of either blocks both
	const isPending = isSaving || isUndoing;
	const menu = view.mode === "closed" ? null : view;
	// Only this menu: a save that ends late must not close what has opened since
	const close = useCallback(() => menu && closeMenu(menu), [closeMenu, menu]);
	// Escape, a press outside and Back, for a menu that has something to do before it closes
	const menuClose = useRef<(() => void) | null>(null);
	const setMenuClose = useCallback((close: (() => void) | null) => {
		menuClose.current = close;
	}, []);
	const requestClose = useCallback(() => (menuClose.current ?? close)(), [close]);

	return (
		<>
			{menu && (
				<Dialog
					onClose={requestClose}
					isPending={isPending}
					aria-label={LABELS[menu.mode]}
					{...(menu.mode === "entry" && {
						"aria-labelledby": titleId,
						opener: findTrackerCell(menu.cell.date, menu.cell.targetId),
					})}
				>
					<ErrorBoundary
						key={menuKey(menu)}
						fallback={(retry) => (
							<BrokenMenu titleId={titleId} onRetry={retry} onClose={close} isPending={isPending} />
						)}
					>
						{menu.mode === "entry" && (
							<EntryModal
								cell={menu.cell}
								resume={menu.resume}
								titleId={titleId}
								closeModal={close}
								setMenuClose={setMenuClose}
								isPending={isPending}
								commit={commit}
							/>
						)}
						{menu.mode === "protocol-target" && (
							<ProtocolTargetMenu
								protocolId={menu.protocolId}
								targetId={menu.targetId}
								closeModal={close}
								setMenuClose={setMenuClose}
								isPending={isPending}
								commit={commit}
							/>
						)}
						{menu.mode === "protocol" && (
							<ProtocolPreview summary={menu.summary} isPending={isPending} commit={commit} />
						)}
					</ErrorBoundary>
				</Dialog>
			)}

			{/* Always there, because the open dialog's `aria-owns` points at it */}
			<div id={TOAST_ID}>
				<p id={ANNOUNCER_ID} className="sr-only" aria-live="polite" />
				{toast && (
					<UndoToast
						key={`${toast.date}:${toast.targetId}`}
						toast={toast}
						onUndo={() => undoToast(toast)}
						hasUndoKey={hasUndoKey}
						onDismiss={dismissToast}
						onHide={() => {
							saveAppearance({ savedToast: false });
							dismissToast(toast);
						}}
						isPending={isPending || isQuickWriting}
						isUndoing={isUndoing}
					/>
				)}
			</div>
		</>
	);
};

export default Modal;
