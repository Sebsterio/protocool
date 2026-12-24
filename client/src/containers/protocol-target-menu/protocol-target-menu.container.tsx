import { useAlert } from "@/contexts/alert";
import type { Commit } from "@/contexts/alert";
import { NEW_TARGET } from "@/contexts/modal";
import { addTargetTo, updateTarget } from "@/data/protocol-edits";
import { newTarget } from "@/data/protocol-targets";
import type { Target } from "@/data/protocol-targets";
import { useTarget } from "@/data/protocols";
import { useCallback, useEffect, useState } from "react";

import { Spinner } from "@/components";

import { DEFAULT_ICON_KEY } from "@/assets/icons/target-icons";

import ProtocolTargetMenu from "./protocol-target-menu";

interface TargetRef {
	protocolId: string;
	/** The target to edit, or `NEW_TARGET`: a blank one, which Save adds at the end and Cancel discards (P-17). */
	targetId: string;
}

interface ProtocolTargetMenuContainerProps extends TargetRef, Commit {
	closeModal: () => void;
	/** Sets what Escape, a press outside and Back do. */
	setMenuClose: (close: (() => void) | null) => void;
}

interface LoadTargetProps extends TargetRef {
	onLoad: (target: Target) => void;
	onMissing: () => void;
}

const LoadTarget = ({ protocolId, targetId, onLoad, onMissing }: LoadTargetProps) => {
	const target = useTarget(protocolId, targetId);
	useEffect(() => {
		if (target) onLoad(target);
		else if (target === null) onMissing();
	}, [target, onLoad, onMissing]);
	return <Spinner />;
};

// Starts from the target as it is saved when the editor opens, and then stops reading it: a change made elsewhere
// doesn't rewrite the draft, and the draft stays when the target or the protocol is deleted. Save changes only the fields
// edited here, on the target as it is by then, or says that it is gone.
const ProtocolTargetMenuContainer = ({
	protocolId,
	targetId,
	closeModal,
	setMenuClose,
	...commit
}: ProtocolTargetMenuContainerProps) => {
	const { showAlert } = useAlert();
	const isNew = targetId === NEW_TARGET;
	const [target, setTarget] = useState(() => (isNew ? newTarget(DEFAULT_ICON_KEY) : null));

	// Removed elsewhere just before the click: there is nothing to edit
	const handleMissing = useCallback(() => {
		showAlert("This target was removed in another tab or on another device.");
		closeModal();
	}, [showAlert, closeModal]);

	if (!target)
		return (
			<LoadTarget
				protocolId={protocolId}
				targetId={targetId}
				onLoad={setTarget}
				onMissing={handleMissing}
			/>
		);
	return (
		<ProtocolTargetMenu
			{...commit}
			closeModal={closeModal}
			setMenuClose={setMenuClose}
			target={target}
			isNew={isNew}
			addTarget={(added) => addTargetTo(protocolId, added)}
			updateTarget={(changes) => updateTarget(protocolId, targetId, changes)}
		/>
	);
};

export default ProtocolTargetMenuContainer;
