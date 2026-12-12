import { useModal } from "@/contexts/modal";

import Modal from "./modal";

const ModalContainer = () => {
	const modal = useModal();
	return (
		<Modal
			mode={modal.mode}
			data={modal.data}
			isOpen={modal.isOpen}
			closeModal={modal.closeModal}
			picking={modal.picking}
			confirming={modal.confirming}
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
