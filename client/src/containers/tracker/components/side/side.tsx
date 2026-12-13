import type { SavedProtocol } from "@/data/protocols";

import { visibleTargets } from "../../tracker.utils";
import { Column, MiniSpinner, TrackerTarget } from "../index";

interface SideProps {
	protocol: SavedProtocol | null | undefined;
	isPickingDate: boolean;
}

const Side = ({ protocol, isPickingDate }: SideProps) => {
	return (
		<Column
			isSide
			head={[<MiniSpinner key="spinner" />]}
			body={
				protocol
					? visibleTargets(protocol).map((target) => (
							<TrackerTarget
								key={target.id}
								protocolId={protocol.id}
								target={target}
								isPickingDate={isPickingDate}
							/>
						))
					: []
			}
		/>
	);
};

export default Side;
