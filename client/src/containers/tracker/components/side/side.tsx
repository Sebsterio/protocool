import type { SavedProtocol } from "@/data/protocols";
import { useState } from "react";
import type { KeyboardEvent } from "react";

import { arrowStep } from "@/utils/arrow-keys";
import { focusTrackerCell } from "@/utils/tracker-cell";

import { visibleTargets } from "../../tracker.utils";
import { Column } from "../column";
import { SideToggle } from "../side-toggle";
import { TrackerTarget } from "../tracker-target";

interface SideProps {
	protocol: SavedProtocol | null | undefined;
	/** The names show next to the icons (T-4). */
	isExpanded: boolean;
	isPickingDate: boolean;
	/** The rows are one line high (A-20). */
	isLow: boolean;
	/** The selected cell's row, whose header grows (T-17). */
	selectedTargetId: string | null;
}

const Side = ({ protocol, isExpanded, isPickingDate, isLow, selectedTargetId }: SideProps) => {
	const targets = visibleTargets(protocol);
	const [lastFocused, setLastFocused] = useState<string | null>(null);
	// The row headers are one Tab stop, and the arrow keys move between them (T-12)
	const tabStop = targets.find((target) => target.id === lastFocused) ?? targets[0];

	const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
		const step = arrowStep(e);
		if (!step?.y || !(e.target instanceof HTMLElement)) return;
		e.preventDefault(); // the browser would scroll
		const headers = [...e.currentTarget.querySelectorAll("button")];
		const next = headers[headers.findIndex((header) => header === e.target) + step.y];
		if (next) focusTrackerCell(next);
	};

	return (
		<Column
			isSide
			bodyProps={
				targets.length
					? {
							role: "toolbar",
							"aria-label": "Targets",
							"aria-orientation": "vertical",
							onKeyDown: handleKeyDown,
						}
					: undefined
			}
			isExpanded={isExpanded}
			head={[<SideToggle key="toggle" isExpanded={isExpanded} />]}
			body={
				protocol
					? targets.map((target) => (
							<TrackerTarget
								key={target.id}
								protocolId={protocol.id}
								target={target}
								isExpanded={isExpanded}
								isPickingDate={isPickingDate}
								isLow={isLow}
								isSelected={target.id === selectedTargetId}
								isTabStop={target.id === tabStop?.id}
								onFocus={() => setLastFocused(target.id)}
							/>
						))
					: []
			}
		/>
	);
};

export default Side;
