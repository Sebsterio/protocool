import type { ReactNode } from "react";

import { getClassNamesFromProps } from "@/utils/component";

import "./page.scss";

/*************************************************
 * Fills parent
 * Scrolls vertically
 * Content wrapper: centered, grows horizontally, limited width (`wide`: a wider limit)
 * `top`: starts at the top, for a page of cards; its limit is wider still
 * Content: no assumptions
 *************************************************/

interface PageProps {
	children?: ReactNode;
	wide?: boolean;
	top?: boolean;
}

export const Page = (props: PageProps) => {
	return (
		<div className={getClassNamesFromProps("page", props, ["wide", "top"])}>
			<div className="page__content">{props.children}</div>
		</div>
	);
};
