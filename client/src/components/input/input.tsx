import { useId } from "react";
import type { ChangeEvent, ReactNode } from "react";

import { getAttributesFromProps, getClassNamesFromProps } from "@/utils/component";

import "./input.scss";

/*****************************************************
 * Generic input/select/textarea component
 *
 * HTML attributes and classNames passed as props
 * if type: select -> options: [['value', 'displayName']]
 *
 *****************************************************/

type InputTarget = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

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

export const Input = (props: InputProps) => {
	const { type, label, handler, options, data } = props;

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
