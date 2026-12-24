import type { ReactNode } from "react";

import { getClassNamesFromProps } from "@/utils/component";

import "./card.scss";

/*************************************************
 * Card: a column on a surface of its own
 * Cards: cards one below the other on a phone, `columns` beside each other on a wide screen
 *************************************************/

interface CardProps {
	children?: ReactNode;
	/** The current one of a list. */
	highlight?: boolean;
	greyedOut?: boolean;
}

export const Card = (props: CardProps) => (
	<div className={getClassNamesFromProps("card", props, ["highlight", "greyedOut"])}>
		{props.children}
	</div>
);

export const Cards = ({ columns, children }: { columns: 2 | 3; children?: ReactNode }) => (
	<div className={`cards cards--columns-${columns}`}>{children}</div>
);
