import type { FocusEventHandler, MouseEventHandler, ReactNode } from "react";

import { getAttributesFromProps, getClassNamesFromProps } from "@/utils/component";

import "./button.scss";

interface ButtonProps {
	text?: string;
	/** What the button acts on: the accessible name is the text, then this ("Show Squats" for "Show" and "Squats"). */
	subject?: string;
	"aria-label"?: string;
	children?: ReactNode;
	handler?: MouseEventHandler<HTMLButtonElement>;
	/** A data attribute: [name, value] renders `data-name="value"`. */
	data?: [string, string | number];
	active?: boolean;
	primary?: boolean;
	compact?: boolean;
	disabled?: boolean;
	/** Does nothing for now, like `disabled`, but keeps the focus: for work that the button itself started. */
	busy?: boolean;
	/** Takes the focus when it appears. */
	autoFocus?: boolean;
	onBlur?: FocusEventHandler<HTMLButtonElement>;
}

export const Button = (props: ButtonProps) => {
	const { text, children, handler, data } = props;

	const attributes: Record<string, unknown> = {
		onClick: props.busy ? undefined : handler,
		"aria-disabled": props.busy || undefined,
		className: getClassNamesFromProps("button", props, ["active", "primary", "compact"]),
		...getAttributesFromProps(props, ["disabled", "aria-label", "autoFocus", "onBlur"]),
	};

	if (text && props.subject) attributes["aria-label"] = `${text} ${props.subject}`;
	if (data) attributes[`data-${data[0]}`] = data[1];

	return (
		<button {...attributes}>
			{text && text}
			{children && children}
		</button>
	);
};
