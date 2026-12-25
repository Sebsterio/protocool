import { getPublished } from "@/api/library";
import { queryClient } from "@/api/query-client";
import { useErrorAlert } from "@/contexts/alert";
import type { Commit } from "@/contexts/alert";
import { useModal } from "@/contexts/modal";
import {
	activateLibraryProtocol,
	saveLibraryProtocol,
	setCurrentProtocol,
	useCurrentProtocol,
	useProtocol,
} from "@/data/protocols";
import type { ProtocolSummary, PublicProtocol } from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { afterDialogStep } from "@/containers/modal/components";
import { PRIVATE_PROTOCOLS_PATH } from "@/routes/paths";

import ProtocolPreview from "./protocol-preview";

interface ProtocolPreviewContainerProps extends Commit {
	summary: ProtocolSummary;
}

// A library protocol in the modal: at once what the list knows of it, and the rest when it has loaded. "Saved" means a protocol with the library copy's id exists; saving makes it the
// user's own, and from then on it is edited in place. The preview closes once the write has committed, so it stays when
// the write fails.
const ProtocolPreviewContainer = ({
	summary,
	isPending,
	commit,
}: ProtocolPreviewContainerProps) => {
	const { closeModal } = useModal();
	const navigate = useNavigate();
	const current = useCurrentProtocol();
	const saved = useProtocol(summary.id);
	const {
		data: protocol,
		error,
		isFetching,
		refetch,
	} = useQuery(
		{
			queryKey: ["library", "protocol", summary.id],
			queryFn: () => getPublished(summary.id),
			// Offline it fails at once, with an error (P-11). By default it would wait without a word
			networkMode: "always",
		},
		queryClient
	);
	useErrorAlert(isFetching ? null : error);

	const save = (protocol: PublicProtocol) =>
		commit(async () => {
			await saveLibraryProtocol(protocol);
			closeModal();
		});

	const activate = (protocol: PublicProtocol | undefined) =>
		commit(async () => {
			// Without it, only a protocol that is saved already can be activated
			await (protocol ? activateLibraryProtocol(protocol) : setCurrentProtocol(summary.id));
			closeModal();
			afterDialogStep(() => navigate(PRIVATE_PROTOCOLS_PATH, { replace: true }));
		});

	return (
		<ProtocolPreview
			summary={summary}
			protocol={protocol}
			isLoading={isFetching}
			tryAgain={() => void refetch()}
			isSaved={!!saved}
			isActivated={current?.id === summary.id}
			isPending={isPending}
			save={save}
			activate={activate}
			closeModal={closeModal}
		/>
	);
};

export default ProtocolPreviewContainer;
