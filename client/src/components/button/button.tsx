import type { DOMAttributes, MouseEvent, MouseEventHandler, ReactNode, Ref } from "react";

import { Glyph } from "@/components/glyph";
import type { GlyphName } from "@/components/glyph";
import { getAttributesFromProps, getClassNamesFromProps } from "@/utils/component";

import "./button.scss";

interface ButtonProps {
	/** In a form, a button without a type sends it, and so does Enter in one of its boxes. */
	type?: "button";
	text?: string;
	/** What the button acts on: the accessible name is the text, then this ("Show Squats" for "Show" and "Squats"). */
	subject?: string;
	"aria-label"?: string;
	/** Before the text, or with `iconOnly` instead of it; the text is then the name and the tooltip. */
	glyph?: GlyphName;
	iconOnly?: boolean;
	children?: ReactNode;
	handler?: MouseEventHandler<HTMLButtonElement>;
	/** More handlers, such as those of a long press. */
	handlers?: DOMAttributes<HTMLButtonElement>;
	/** A data attribute: [name, value] renders `data-name="value"`. */
	data?: [string, string | number];
	active?: boolean;
	/** For the buttons of a set: whether this one is chosen. It looks active, and screen readers say it. */
	pressed?: boolean;
	primary?: boolean;
	compact?: boolean;
	/** The looks of the buttons on a card. */
	filled?: boolean;
	outlined?: boolean;
	plain?: boolean;
	disabled?: boolean;
	/** Does nothing for now, like `disabled`, but keeps the focus: for work that the button itself started. */
	busy?: boolean;
	ref?: Ref<HTMLButtonElement>;
}

export const Button = (props: ButtonProps) => {
	const { text, glyph, iconOnly, children, handler, data } = props;

	const attributes: Record<string, unknown> = {
		...props.handlers,
		onClick: props.busy ? (e: MouseEvent) => e.preventDefault() : handler,
		"aria-disabled": props.busy || undefined,
		"aria-pressed": props.pressed,
		className: getClassNamesFromProps(
			"button",
			{ ...props, active: props.active || props.pressed },
			["active", "primary", "compact", "filled", "outlined", "plain", "iconOnly"]
		),
		...getAttributesFromProps(props, ["type", "disabled", "aria-label", "ref"]),
	};

	if (text && props.subject) attributes["aria-label"] = `${text} ${props.subject}`;
	if (text && iconOnly) {
		attributes["aria-label"] ??= text;
		attributes.title = text;
	}
	if (data) attributes[`data-${data[0]}`] = data[1];

	return (
		<button {...attributes}>
			{glyph && <Glyph name={glyph} />}
			{!iconOnly && text}
			{children && children}
		</button>
	);
};
