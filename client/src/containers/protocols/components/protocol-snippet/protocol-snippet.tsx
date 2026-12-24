import type { SavedProtocol } from "@/data/protocols";
import type { PublicProtocol } from "@app/shared";
import type { Ref } from "react";

import { Col, Snippet, Text } from "@/components";
import { Button } from "@/components";

/** Delete of the only saved protocol brings the starter back, so it reads Reset, unless it is the starter (P-7). */
export const isReset = (id: string, protocolsLength?: number) =>
	id !== "standard" && protocolsLength === 1;

/** What the list passes to a snippet. */
export interface ProtocolSnippetParentProps {
	protocol: SavedProtocol | PublicProtocol;
	isFetched?: boolean;
	protocolsLength?: number;
	/** The View button of a library row. */
	viewRef?: Ref<HTMLButtonElement>;
	open: () => void;
}

interface ProtocolSnippetProps extends ProtocolSnippetParentProps {
	isSaved: boolean;
	isActivated: boolean;
	activate: () => void;
	remove: () => void;
	duplicate: () => void;
}

export const ProtocolSnippet = ({
	// parent
	protocol,
	isFetched,
	protocolsLength,
	viewRef,
	open,
	// from the container
	isSaved,
	isActivated,
	activate,
	remove,
	duplicate,
}: ProtocolSnippetProps) => {
	const { id, name } = protocol;
	const author = "author" in protocol ? protocol.author : undefined;

	const reset = isReset(id, protocolsLength);
	const noSavedProtocols = id === "standard" && protocolsLength === 1;

	// Is in fetched array
	if (isFetched)
		return (
			<Snippet highlight={isActivated} greyedOut={isSaved || isActivated}>
				<Col>
					<Text>{name}</Text>
					<Text secondary>{author}</Text>
				</Col>

				<Button text="View" handler={open} ref={viewRef} />
			</Snippet>
		);

	// Is in saved array
	return (
		<Snippet highlight={isActivated}>
			<Text>{name}</Text>

			<Col>
				<Button text={reset ? "Reset" : "Delete"} handler={remove} disabled={noSavedProtocols} />
				<Button text="Duplicate" handler={duplicate} />
			</Col>

			<Col>
				<Button text="Edit" handler={open} />
				<Button text="Activate" handler={activate} disabled={isActivated} />
			</Col>
		</Snippet>
	);
};

export default ProtocolSnippet;
