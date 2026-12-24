import type { PageMenu } from "@/contexts/modal";
import type { PublicProtocol } from "@app/shared";
import { useState } from "react";

import { Button, Snippet, Spinner, Stack } from "@/components";

import { ProtocolSnippet } from "../index";

interface ProtocolsListFetchedProps {
	protocols: PublicProtocol[];
	downloading: boolean;
	/** Missing when none are left. */
	getMore: (() => void) | undefined;
	/** Only when nothing could be loaded. */
	tryAgain: (() => void) | undefined;
	openModal: (menu: PageMenu) => void;
}

const ProtocolsList = ({
	protocols,
	downloading,
	getMore,
	tryAgain,
	openModal,
}: ProtocolsListFetchedProps) => {
	// The row that More brings first takes the focus, unless the user has left the button meanwhile
	const [firstNew, setFirstNew] = useState<number | null>(null);
	const viewProtocol = (protocol: PublicProtocol) => openModal({ mode: "protocol", protocol });

	return (
		<Stack compact>
			{protocols.map((protocol, i) => {
				return (
					<ProtocolSnippet
						isFetched
						key={protocol.id}
						protocol={protocol}
						autoFocus={i === firstNew}
						open={() => viewProtocol(protocol)}
					/>
				);
			})}

			{downloading && (
				<Snippet>
					<Spinner />
				</Snippet>
			)}
			{getMore && (
				<Button
					text="More"
					busy={downloading}
					handler={() => {
						setFirstNew(protocols.length);
						getMore();
					}}
					onBlur={() => setFirstNew(null)}
				/>
			)}
			{tryAgain && <Button text="Try again" busy={downloading} handler={tryAgain} />}
		</Stack>
	);
};

export default ProtocolsList;
