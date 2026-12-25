import { useState } from "react";

import { Glyph, Input } from "@/components";

import { toNumber } from "../entry-modal.utils";

import { stepValue } from "./number-steps";

import "./number-with-arrows.scss";

interface NumberWithArrowsProps {
	label: string;
	/** Undefined for an empty box. */
	value: number | undefined;
	max: number;
	setValue: (value: number | undefined) => void;
}

/** A number box between two arrows, which change it by 1 (M-15). */
export const NumberWithArrows = ({ label, value, max, setValue }: NumberWithArrowsProps) => {
	/** The number that the last press made. Typing makes others, which the box itself tells. */
	const [stepped, setStepped] = useState<number | null>(null);

	const arrow = (step: 1 | -1) => (
		<button
			type="button"
			className="button number-with-arrows__arrow"
			aria-label={`${step < 0 ? "−1" : "+1"} ${label}`}
			onMouseDown={(e) => e.preventDefault()} // the box keeps the focus, and with it the keyboard
			onClick={() => {
				const next = stepValue(value, step, max);
				setStepped(next);
				setValue(next);
			}}
		>
			<Glyph name={step < 0 ? "left" : "right"} />
		</button>
	);

	return (
		<div className="number-with-arrows">
			{arrow(-1)}
			<Input
				type="number"
				label={label}
				column
				narrow
				min={0}
				max={max}
				value={value ?? ""}
				handler={(text) => setValue(toNumber(text))}
			/>
			{arrow(1)}
			<span className="sr-only" aria-live="polite">
				{stepped !== null && stepped === value && `${label} ${stepped}`}
			</span>
		</div>
	);
};
