import type { PageMenu } from "@/contexts/modal";
import type { PublicProtocol } from "@app/shared";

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
	const viewProtocol = (protocol: PublicProtocol) => openModal({ mode: "protocol", protocol });

	return (
		<Stack compact>
			{protocols.map((protocol) => {
				return (
					<ProtocolSnippet
						isFetched
						key={protocol.id}
						protocol={protocol}
						open={() => viewProtocol(protocol)}
					/>
				);
			})}

			{downloading ? (
				<Snippet>
					<Spinner />
				</Snippet>
			) : (
				<>
					{getMore && <Button text="More" handler={getMore} />}
					{tryAgain && <Button text="Try again" handler={tryAgain} />}
				</>
			)}
		</Stack>
	);
};

export default ProtocolsList;
