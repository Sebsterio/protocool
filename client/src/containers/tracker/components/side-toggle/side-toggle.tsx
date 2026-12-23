import { saveAppearance } from "@/data/appearance";

import "./side-toggle.scss";

interface SideToggleProps {
	isExpanded: boolean;
}

const EXPAND_PATH = "M9 7l-5 5 5 5M15 7l5 5-5 5";
const COLLAPSE_PATH = "M4 7l5 5-5 5M20 7l-5 5 5 5";

/** The tracker's corner: shows or hides the targets' names (T-4). */
const SideToggle = ({ isExpanded }: SideToggleProps) => (
	<button
		type="button"
		className="side-toggle"
		aria-label={isExpanded ? "Hide target names" : "Show target names"}
		onClick={() => saveAppearance({ targetsExpanded: !isExpanded })}
	>
		{/* Inline and not an <img>, so that it takes the button's text colour */}
		<svg className="side-toggle__icon" viewBox="0 0 24 24" aria-hidden="true">
			<path d={isExpanded ? COLLAPSE_PATH : EXPAND_PATH} />
		</svg>
	</button>
);

export default SideToggle;
