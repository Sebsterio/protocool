import type { ReactNode } from "react";

import { getClassNamesFromProps } from "@/utils/component";

import "./row.scss";

interface RowProps {
	children?: ReactNode;
	center?: boolean;
}

export const Row = (props: RowProps) => {
	const { children } = props;

	const classes = getClassNamesFromProps("row", props, ["center"]);

	return <div className={classes}>{children}</div>;
};
