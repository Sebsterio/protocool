import type { Commit } from "@/contexts/alert";
import { addTargetTo, updateTarget } from "@/data/protocol-edits";
import type { Target } from "@/data/protocol-targets";

import ProtocolTargetMenu from "./protocol-target-menu";

export interface ProtocolTargetMenuData {
	protocolId: string;
	/** What the menu starts from. Save changes only the fields edited here, on the target as it is saved by then. */
	target: Target;
	/** A blank target from Add target: Save adds it at the end, Cancel discards it (P-17). */
	isNew?: boolean;
}

interface ProtocolTargetMenuContainerProps extends Commit {
	data: ProtocolTargetMenuData;
	closeModal: () => void;
}

// Doesn't read the protocol: the draft stays on screen when the protocol or the target is deleted elsewhere, and Save
// then says so
const ProtocolTargetMenuContainer = ({ data, ...props }: ProtocolTargetMenuContainerProps) => {
	const { protocolId, target, isNew = false } = data;
	return (
		<ProtocolTargetMenu
			{...props}
			target={target}
			isNew={isNew}
			addTarget={(added) => addTargetTo(protocolId, added)}
			updateTarget={(changes) => updateTarget(protocolId, target.id, changes)}
		/>
	);
};

export default ProtocolTargetMenuContainer;
