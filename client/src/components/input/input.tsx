import { useId, useState } from "react";
import type { ChangeEvent, KeyboardEvent, ReactNode } from "react";

import { getAttributesFromProps, getClassNamesFromProps } from "@/utils/component";
import { cleanNumberText, readNumberText } from "@/utils/number-text";

import "./input.scss";

/*****************************************************
 * Generic input/select/textarea component
 *
 * HTML attributes and classNames passed as props
 * if type: select -> options: [['value', 'displayName']]
 * if type: number -> whole numbers from 0 to `max`; the handler gets the number as text, "" when the box is empty
 *
 *****************************************************/

export type InputTarget = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export interface InputProps {
	type?: string;
	label?: ReactNode;
	"aria-label"?: string;
	handler: (value: string, target: InputTarget) => void;
	/** For a select: [value, display name] pairs. */
	options?: [string, string][];
	/** A data attribute: [name, value] renders `data-name="value"`. */
	data?: [string, string | number];
	id?: string;
	name?: string;
	value?: string | number | boolean;
	min?: number | string;
	max?: number | string;
	/** For a number box whose empty text stands for 0. */
	emptyIsZero?: boolean;
	/** Which on-screen keyboard the box opens; "none" for none. */
	inputMode?: "none" | "numeric";
	placeholder?: string;
	/** What the browser can fill in: a token of the HTML autocomplete attribute. */
	autoComplete?: string;
	disabled?: boolean;
	checked?: boolean;
	cols?: number;
	rows?: number;
	// classNames
	column?: boolean;
	narrow?: boolean;
}

/**
 * A number box. It keeps the text as typed until it loses the focus, and tells the number that the text stands for: to
 * round the text itself at each key would turn 12.25 into 125. A native number box would drop a "," in some languages,
 * and lets the mouse wheel change the number (M-31).
 */
const useNumberText = ({ value, max, emptyIsZero, inputMode, handler }: InputProps) => {
	const [text, setText] = useState<string | null>(null);
	const limit = max === undefined ? undefined : Number(max);
	const numberIn = (typed: string) =>
		String(readNumberText(typed, limit) ?? (emptyIsZero ? 0 : ""));
	const current = String(value ?? "");
	return {
		type: "text",
		role: "spinbutton",
		autoComplete: "off",
		inputMode: inputMode ?? "numeric",
		"aria-valuemin": 0,
		"aria-valuemax": limit,
		"aria-valuenow": current === "" ? undefined : Number(current),
		// A step button or another tab can have changed the number since
		value: text !== null && numberIn(text) === current ? text : current,
		onChange: ({ target }: ChangeEvent<InputTarget>) => {
			const typed = cleanNumberText(target.value);
			const number = numberIn(typed);
			setText(limit !== undefined && Number(typed.replace(",", ".")) > limit ? number : typed);
			handler(number, target);
		},
		onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
			const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
			if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
			e.preventDefault();
			const next = String(Math.min(limit ?? Infinity, Math.max(0, Number(current) + step)));
			setText(null);
			handler(next, e.currentTarget);
		},
		onBlur: () => setText(null),
	};
};

export const Input = (props: InputProps) => {
	const { type, label, handler, options, data } = props;
	const numberText = useNumberText(props);

	// A labelled input gets a stable unique id (or the one passed in) that its label's htmlFor points at
	const generatedId = useId();
	const id = props.id ?? (label ? generatedId : undefined);

	// Container classNames
	const classes = getClassNamesFromProps("input", props, [
		["type", "value-only"],
		"column",
		"narrow",
	]);

	// Input element HTML attributes
	const attributes: Record<string, unknown> & {
		className: string;
		onChange: (e: ChangeEvent<InputTarget>) => void;
		id?: string;
	} = {
		className: "input__input",
		onChange: (e) => handler(e.target.value, e.target),
		...getAttributesFromProps(props, [
			"aria-label",
			"name",
			"value",
			"min",
			"max",
			"inputMode",
			"placeholder",
			"autoComplete",
			"disabled",
			["checked", type === "checkbox"],
			["type", type !== "textarea"],
			["cols", type === "textarea", String],
			["rows", type === "textarea", String],
		]),
		...(type === "number" && numberText),
	};
	if (id !== undefined) attributes.id = id;
	if (data) attributes[`data-${data[0]}`] = data[1];

	// Render
	return (
		<div className={classes}>
			{label && (
				<label className="input__label" htmlFor={attributes.id}>
					{label}
				</label>
			)}
			{type === "textarea" ? (
				<textarea {...attributes}></textarea>
			) : type === "select" ? (
				<select {...attributes}>
					{options &&
						options.map((opt) => (
							<option value={opt[0]} key={opt[0]}>
								{opt[1]}
							</option>
						))}
				</select>
			) : (
				<input {...attributes} />
			)}
		</div>
	);
};

export const TextInput = (props: Omit<InputProps, "type">) => <Input type="text" {...props} />;

export const TextArea = (props: Omit<InputProps, "type">) => <Input type="textarea" {...props} />;
