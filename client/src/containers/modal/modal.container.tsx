import { useModal } from "@/contexts/modal";

import Modal from "./modal";

const ModalContainer = () => {
	const modal = useModal();
	return (
		<Modal
			view={modal.view}
			closeModal={modal.closeModal}
			cancelPicking={modal.cancelPicking}
			confirmReplace={modal.confirmReplace}
			cancelReplace={modal.cancelReplace}
			deleted={modal.deleted}
			undoDelete={modal.undoDelete}
			isUndoing={modal.isUndoing}
			dismissDeleted={modal.dismissDeleted}
		/>
	);
};

export default ModalContainer;
