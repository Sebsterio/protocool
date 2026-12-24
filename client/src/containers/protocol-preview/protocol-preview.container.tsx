import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import {
	activateLibraryProtocol,
	saveLibraryProtocol,
	useCurrentProtocol,
	useProtocol,
} from "@/data/protocols";
import type { PublicProtocol } from "@app/shared";
import { useNavigate } from "react-router";

import { afterDialogStep } from "@/containers/modal/components";
import { PRIVATE_PROTOCOLS_PATH } from "@/routes/paths";

import ProtocolPreview from "./protocol-preview";

interface ProtocolPreviewContainerProps extends Commit {
	protocol: PublicProtocol;
}

// A library protocol in the modal. "Saved" means a protocol with the library copy's id exists; saving makes it the
// user's own, and from then on it is edited in place. The preview closes once the write has committed, so it stays when
// the write fails.
const ProtocolPreviewContainer = ({
	protocol,
	isPending,
	commit,
}: ProtocolPreviewContainerProps) => {
	const { closeModal } = useModal();
	const navigate = useNavigate();
	const current = useCurrentProtocol();
	const saved = useProtocol(protocol.id);

	const save = () =>
		commit(async () => {
			await saveLibraryProtocol(protocol);
			closeModal();
		});

	const activate = () =>
		commit(async () => {
			await activateLibraryProtocol(protocol);
			closeModal();
			afterDialogStep(() => navigate(PRIVATE_PROTOCOLS_PATH, { replace: true }));
		});

	return (
		<ProtocolPreview
			protocol={protocol}
			isSaved={!!saved}
			isActivated={current?.id === protocol.id}
			isPending={isPending}
			save={save}
			activate={activate}
			closeModal={closeModal}
		/>
	);
};

export default ProtocolPreviewContainer;
