import type { SavedProtocol } from "@/data/protocols";

import { visibleTargets } from "../../tracker.utils";
import { Column, MiniSpinner, SideToggle, TrackerTarget } from "../index";

interface SideProps {
	protocol: SavedProtocol | null | undefined;
	/** The names show next to the icons (T-4). */
	isExpanded: boolean;
	isPickingDate: boolean;
}

const Side = ({ protocol, isExpanded, isPickingDate }: SideProps) => {
	return (
		<Column
			isSide
			isExpanded={isExpanded}
			head={[<SideToggle key="toggle" isExpanded={isExpanded} />, <MiniSpinner key="spinner" />]}
			body={
				protocol
					? visibleTargets(protocol).map((target) => (
							<TrackerTarget
								key={target.id}
								protocolId={protocol.id}
								target={target}
								isExpanded={isExpanded}
								isPickingDate={isPickingDate}
							/>
						))
					: []
			}
		/>
	);
};

export default Side;
