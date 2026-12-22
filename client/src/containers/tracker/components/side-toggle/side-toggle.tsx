import { saveAppearance } from "@/data/appearance";

import "./side-toggle.scss";

interface SideToggleProps {
	isExpanded: boolean;
}

/** The tracker's corner: shows or hides the targets' names (T-4). */
const SideToggle = ({ isExpanded }: SideToggleProps) => (
	<button
		type="button"
		className="side-toggle"
		aria-label={isExpanded ? "Hide target names" : "Show target names"}
		onClick={() => saveAppearance({ targetsExpanded: !isExpanded })}
	>
		{isExpanded ? "><" : "<>"}
	</button>
);

export default SideToggle;
