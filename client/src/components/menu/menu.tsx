import type { ReactNode } from "react";

import "./menu.scss";

/*************************************************
 * Grows vertically to contain children, limited height
 * Header & footer: optional, non-scrollable
 * Content container: Grows vertically to fill free space,
 *   overflow Y-scrollable
 * contentLabel: optional; makes the content a keyboard-focusable named region, so keyboard users can scroll it.
 *   Pass it where the content can overflow (axe: scrollable-region-focusable, #115)
 *************************************************/

interface MenuProps {
	header?: ReactNode;
	footer?: ReactNode;
	contentLabel?: string;
	children?: ReactNode;
}

export const Menu = ({ header, footer, contentLabel, children }: MenuProps) => {
	return (
		<div className="menu">
			{header && <div className="menu__header">{header}</div>}

			<div
				className="menu__content"
				{...(contentLabel && { role: "region", "aria-label": contentLabel, tabIndex: 0 })}
			>
				{children}
			</div>

			{footer && <div className="menu__footer">{footer}</div>}
		</div>
	);
};

export default Menu;
