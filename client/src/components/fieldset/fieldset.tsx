import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

import "./fieldset.scss";

/*************************************************
 * Disables every input and button inside it at once, and has no look of its own
 * A control that gets disabled loses the focus; it gets it back when the fieldset is enabled again
 *************************************************/

interface FieldsetProps {
	disabled: boolean;
	/** A dialog covers it: nothing inside can take the focus or be clicked, and assistive technology skips it. */
	inert?: boolean;
	children?: ReactNode;
}

export const Fieldset = ({ disabled, inert = false, children }: FieldsetProps) => {
	const focused = useRef<HTMLElement | null>(null);

	// A layout effect: the focus is back as soon as the controls are, before a key press could get lost
	useLayoutEffect(() => {
		// Only when nothing else took the focus meanwhile
		if (!disabled && document.activeElement === document.body) focused.current?.focus();
	}, [disabled]);

	return (
		<fieldset
			className="fieldset"
			disabled={disabled}
			inert={inert}
			onFocus={(e) => (focused.current = e.target)}
			onBlur={(e) => {
				// Not when disabling the fieldset is what took the focus away
				if (!e.currentTarget.disabled) focused.current = null;
			}}
		>
			{children}
		</fieldset>
	);
};
