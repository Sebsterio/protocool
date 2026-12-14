import { useCommit, useReport } from "@/contexts/alert";
import {
	deleteProtocol,
	duplicateProtocol,
	setCurrentProtocol,
	useCurrentProtocol,
	useProtocol,
} from "@/data/protocols";
import { useState } from "react";

import { AskDialog } from "@/containers/modal/components";

import ProtocolSnippet, { isReset } from "./protocol-snippet";
import type { ProtocolSnippetParentProps } from "./protocol-snippet";

const ProtocolSnippetContainer = (props: ProtocolSnippetParentProps) => {
	const { protocol, protocolsLength } = props;
	const reset = isReset(protocol.id, protocolsLength);
	const report = useReport();
	const { isPending, commit } = useCommit();
	const current = useCurrentProtocol();
	// "Saved" means a protocol record with this id exists (a library protocol is saved under its own id)
	const saved = useProtocol(protocol.id);
	// Delete (or Reset, P-7) asks first (P-6)
	const [asking, setAsking] = useState(false);

	// Keep data: the protocol goes and its targets are archived, entries kept. And data: their entries go too (P-6).
	// The dialog closes once that has committed
	const remove = (deleteData: boolean) =>
		commit(async () => {
			await deleteProtocol(protocol.id, undefined, { deleteData });
			setAsking(false);
		});

	return (
		<>
			<ProtocolSnippet
				{...props}
				isActivated={current?.id === protocol.id}
				isSaved={!!saved}
				activate={() => report(() => setCurrentProtocol(protocol.id))}
				duplicate={() => report(() => duplicateProtocol(protocol.id))}
				remove={() => setAsking(true)}
			/>
			{asking && (
				<AskDialog
					title={`${reset ? "Reset" : "Delete"} ${protocol.name}?`}
					onCancel={() => setAsking(false)}
					isPending={isPending}
					choices={[
						{ label: "Delete protocol, keep data", onChoose: () => remove(false) },
						{ label: "Delete protocol and data", onChoose: () => remove(true) },
					]}
				>
					{reset && <p>The starter protocol replaces it.</p>}
					<p>Keep data keeps the entries of its targets, for statistics.</p>
					<p>And data deletes them.</p>
				</AskDialog>
			)}
		</>
	);
};

export default ProtocolSnippetContainer;
