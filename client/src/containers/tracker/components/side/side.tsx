import type { SavedProtocol } from "@/data/protocols";

import { visibleTargets } from "../../tracker.utils";
import { Column, MiniSpinner, TrackerTarget } from "../index";

const Side = ({ protocol }: { protocol: SavedProtocol | null | undefined }) => {
	return (
		<Column
			isSide
			head={[<MiniSpinner key="spinner" />]}
			body={
				protocol
					? visibleTargets(protocol).map((target) => (
							<TrackerTarget key={target.id} protocolId={protocol.id} target={target} />
						))
					: []
			}
		/>
	);
};

export default Side;
