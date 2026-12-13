import { useModal } from "@/contexts/modal";

import Modal from "./modal";

const ModalContainer = () => {
	const modal = useModal();
	return (
		<Modal
			view={modal.view}
			closeModal={modal.closeModal}
			toast={modal.toast}
			undoToast={modal.undoToast}
			isUndoing={modal.isUndoing}
			dismissToast={modal.dismissToast}
		/>
	);
};

export default ModalContainer;
