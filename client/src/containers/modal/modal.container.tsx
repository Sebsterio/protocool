import { useModal } from "@/contexts/modal";
import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router";

import Modal from "./modal";
import { useUndoKey } from "./use-undo-key";

const ModalContainer = () => {
	const modal = useModal();
	const { closeModal } = modal;
	// Any navigation closes the open modal and forgets a cell still being read (A-8). While the modal is open, only a longer
	// jump in the history is one: Back closes the modal and stays on the page (A-22). The Entry modal stores its last edits as
	// it goes. Only a change of the location counts, not the first render
	const { key } = useLocation();
	const seen = useRef(key);
	useLayoutEffect(() => {
		if (seen.current === key) return;
		seen.current = key;
		closeModal();
	}, [key, closeModal]);

	// Only on the Tracker, where the change shows. Not while a cell is read: the modal would open on what Undo replaces
	const { view, step, startPicking, isUndoing, quickWrite } = modal;
	const isOnTracker = !!startPicking;
	const isReading = view.mode === "closed" && !!view.opening;
	useUndoKey(
		isOnTracker && !!step && !isReading && !isUndoing && !quickWrite.isPending,
		modal.undoStep
	);

	return (
		<Modal
			view={modal.view}
			closeMenu={modal.closeMenu}
			toast={modal.toast}
			hasUndoKey={isOnTracker && modal.toast === step}
			undoToast={modal.undoToast}
			isUndoing={modal.isUndoing}
			isQuickWriting={modal.quickWrite.isPending}
			dismissToast={modal.dismissToast}
		/>
	);
};

export default ModalContainer;
