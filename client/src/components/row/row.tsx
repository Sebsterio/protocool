import type { ReactNode } from "react";

import { getClassNamesFromProps } from "@/utils/component";

import "./row.scss";

interface RowProps {
	children?: ReactNode;
	wrap?: boolean;
	center?: boolean;
}

export const Row = (props: RowProps) => {
	const { children } = props;

	const classes = getClassNamesFromProps("row", props, ["wrap", "center"]);

	return <div className={classes}>{children}</div>;
};

// export const MenuNav = ({ children }) => (
// 	<div className="menu-nav">
// 		{children.map((child, i) => (
// 			<div key={i} className="menu-nav__item">
// 				{child}
// 			</div>
// 		))}
// 	</div>
// );
