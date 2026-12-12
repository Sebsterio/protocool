import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import "./fieldset.scss";

/*************************************************
 * Disables every input and button inside it at once, and has no look of its own
 * A control that gets disabled loses the focus; it gets it back when the fieldset is enabled again
 *************************************************/

interface FieldsetProps {
	disabled: boolean;
	children?: ReactNode;
}

export const Fieldset = ({ disabled, children }: FieldsetProps) => {
	const focused = useRef<HTMLElement | null>(null);

	useEffect(() => {
		// Only when nothing else took the focus meanwhile
		if (!disabled && document.activeElement === document.body) focused.current?.focus();
	}, [disabled]);

	return (
		<fieldset
			className="fieldset"
			disabled={disabled}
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
