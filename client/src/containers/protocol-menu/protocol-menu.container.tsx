import { publishToLibrary } from "@/api/library";
import { queryClient } from "@/api/query-client";
import { errorMessage, useAlert, useReport } from "@/contexts/alert";
import { useAuth } from "@/contexts/auth";
import { useModal } from "@/contexts/modal";
import {
	deleteTargetFrom,
	duplicateTargetIn,
	hideTargetIn,
	moveTargetIn,
	showTargetIn,
	updateProtocol,
} from "@/data/protocol-edits";
import { getProtocolOf, useProtocol } from "@/data/protocols";
import type { SavedProtocol } from "@/data/protocols";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";

import Spinner from "@/components/spinner";
import NotFound from "@/containers/not-found";

import ProtocolMenu from "./protocol-menu";

const ProtocolMenuContainer = ({ protocolId }: { protocolId: string }) => {
	const protocol = useProtocol(protocolId);
	// The protocol as last seen: if it's deleted elsewhere while the editor is open, an unsaved draft stays on screen
	const [lastSeen, setLastSeen] = useState<SavedProtocol | null>(null);
	if (protocol && protocol !== lastSeen) setLastSeen(protocol);
	const report = useReport();
	const { openModal } = useModal();
	const { user, forAccount } = useAuth();
	const { showAlert, clearAlert } = useAlert();

	// Publishing sends a copy of the protocol to the public library (it needs a session). The server leaves out the
	// hidden targets (P-31).
	const publication = useMutation(
		{
			// Offline it fails at once. By default it would wait, then publish whatever the protocol is on reconnecting
			networkMode: "always",
			// Reads the protocol as it is now, not as last rendered: a library copy can't be withdrawn (P-31). Only the signed-in
			// user's own protocol goes out, and only under their name (#222)
			mutationFn: ({ id, allowRepublish }: { id: string; allowRepublish: boolean }) =>
				forAccount(async (account) => {
					const current = await getProtocolOf(account, id);
					if (!current)
						throw new Error("This protocol no longer exists, so it can't be published.");
					const { id: _id, ...data } = current;
					return publishToLibrary(account, { protocol: data, allowRepublish });
				}),
			onError: (error) => showAlert(errorMessage(error)),
		},
		queryClient
	);

	if (protocol === undefined) return <Spinner />;
	// An id that isn't a saved protocol (a stale link, cleared storage)
	const shown = protocol ?? lastSeen;
	if (!shown) return <NotFound />;
	return (
		<ProtocolMenu
			protocol={shown}
			isDeleted={protocol === null}
			updateProtocol={(changes) => updateProtocol(protocolId, changes)}
			hideTarget={(id) => hideTargetIn(protocolId, id)}
			deleteTarget={(id, deleteData) => deleteTargetFrom(protocolId, id, undefined, { deleteData })}
			// Nothing waits on these three
			duplicateTarget={(id) => report(() => duplicateTargetIn(protocolId, id))}
			moveTarget={(id, direction) => report(() => moveTargetIn(protocolId, id, direction))}
			showTarget={(id) => report(() => showTargetIn(protocolId, id))}
			openModal={openModal}
			canPublish={!!user && protocol !== null}
			// Asking again takes the last failure away: it covers the question, and no longer holds after a success
			onAskToPublish={() => publication.error && clearAlert(errorMessage(publication.error))}
			publish={(allowRepublish) => publication.mutate({ id: protocolId, allowRepublish })}
			isPublishing={publication.isPending}
			isPublished={publication.isSuccess}
		/>
	);
};

// The route element: takes the protocol id from the URL
const ProtocolMenuRoute = () => {
	const { protocolId } = useParams();
	// Keyed on the id so the inputs and the last seen protocol start over for another protocol
	return <ProtocolMenuContainer key={protocolId} protocolId={protocolId ?? ""} />;
};

export default ProtocolMenuRoute;
