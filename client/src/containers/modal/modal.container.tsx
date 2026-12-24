import { useModal } from "@/contexts/modal";
import { useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router";

import Modal from "./modal";

const ModalContainer = () => {
	const modal = useModal();
	const { closeModal } = modal;
	// Any navigation (Back, Forward, a link) closes the open modal and forgets a cell still being read (A-8). The Entry
	// modal stores its last edits as it goes (A-22). Only a change of the location counts, not the first render
	const { key } = useLocation();
	const seen = useRef(key);
	useLayoutEffect(() => {
		if (seen.current === key) return;
		seen.current = key;
		closeModal();
	}, [key, closeModal]);

	return (
		<Modal
			view={modal.view}
			closeMenu={modal.closeMenu}
			toast={modal.toast}
			undoToast={modal.undoToast}
			isUndoing={modal.isUndoing}
			dismissToast={modal.dismissToast}
		/>
	);
};

export default ModalContainer;
