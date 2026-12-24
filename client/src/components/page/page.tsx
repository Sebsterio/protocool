import type { ReactNode } from "react";

import "./page.scss";

/*************************************************
 * Fills parent
 * Scrolls vertically
 * Content wrapper: centered, grows horizontally, limited width (`wide`: a wider limit)
 * Content: no assumptions
 *************************************************/

export const Page = ({ children, wide }: { children?: ReactNode; wide?: boolean }) => {
	return (
		<div className={wide ? "page page--wide" : "page"}>
			<div className="page__content">{children}</div>
		</div>
	);
};
