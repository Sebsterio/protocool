import type { PageMenu } from "@/contexts/modal";
import type { PublicProtocol } from "@workout-optimizer/shared";

import { Button, Snippet, Spinner, Stack } from "@/components";

import { ProtocolSnippet } from "../index";

interface ProtocolsListFetchedProps {
	protocols: PublicProtocol[];
	downloading: boolean;
	getProtocols: () => void;
	openModal: (menu: PageMenu) => void;
}

const ProtocolsList = ({
	protocols,
	downloading,
	getProtocols,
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
				<Button text="More" handler={getProtocols} />
			)}
		</Stack>
	);
};

export default ProtocolsList;
