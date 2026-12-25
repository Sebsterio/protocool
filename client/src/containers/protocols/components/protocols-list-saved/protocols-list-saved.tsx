import type { SavedProtocol } from "@/data/protocols";

import { Cards } from "@/components";

import { ProtocolCard } from "../protocol-card";

interface ProtocolsListSavedProps {
	protocols: SavedProtocol[];
	editProtocol: (protocol: SavedProtocol) => void;
}

const ProtocolsList = ({ protocols, editProtocol }: ProtocolsListSavedProps) => {
	return (
		<Cards columns={2}>
			{protocols.map((protocol) => (
				<ProtocolCard
					key={protocol.id}
					protocol={protocol}
					protocolsLength={protocols.length}
					open={() => editProtocol(protocol)}
				/>
			))}
		</Cards>
	);
};

export default ProtocolsList;
