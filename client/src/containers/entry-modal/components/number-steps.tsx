import { useEffect, useRef, useState } from "react";

import type { Value } from "../entry-modal.utils";

import { GUARD_MS } from "./changed-warning";

import "./number-steps.scss";

/** By type: a large number, such as steps or metres, takes larger ones. */
const STEPS = {
	number: [-5, -1, 1, 5],
	"large-number": [-1000, -100, -10, 10, 100, 1000],
};
export type NumberType = keyof typeof STEPS;
/** What an arrow key adds to a large number: the smallest step. */
export const LARGE_KEY_STEP = 10;

/** A box's value after a step: an empty box counts as 0, and the box's limits hold (M-31). */
export const stepValue = (value: Value | undefined, step: number, max: number) =>
	Math.min(max, Math.max(0, (typeof value === "number" ? value : 0) + step));

interface NumberStepsProps {
	/** The name of the box that the row is for. */
	label: string;
	type: NumberType;
	value: Value | undefined;
	max: number;
	onStep: (step: number) => void;
}

/** The row of buttons for the number box that was tapped last (M-31). `useNumberSteps` says which that is. */
export const NumberSteps = ({ label, type, value, max, onStep }: NumberStepsProps) => {
	const row = useRef<HTMLDivElement>(null);
	/** The number that the last press made. Typing makes others, which the box itself tells. */
	const [stepped, setStepped] = useState<number | null>(null);
	// The second tap of a double tap on the box must not press a button that has just come in under the finger
	const shownAt = useRef<number>(undefined);
	useEffect(() => {
		shownAt.current = performance.now();
		// In a dialog that scrolls, the row can be out of view. Not during the tap that brought it
		const timer = setTimeout(() => {
			const top = row.current?.getBoundingClientRect().top;
			row.current?.scrollIntoView?.({ block: "nearest" });
			// It has come in under the finger again
			if (row.current?.getBoundingClientRect().top !== top) shownAt.current = performance.now();
		}, 300);
		return () => clearTimeout(timer);
	}, []);

	return (
		<div
			ref={row}
			className={`number-steps number-steps--${type}`}
			role="group"
			aria-label={`Change ${label}`}
			onMouseDown={(e) => e.preventDefault()} // the box keeps the focus, and with it the keyboard
		>
			{STEPS[type].map((step) => {
				const text = step < 0 ? `−${-step}` : `+${step}`;
				return (
					<button
						key={step}
						type="button"
						className="button number-steps__button"
						aria-label={`${text} ${label}`}
						onClick={(e) => {
							const isTooSoon = performance.now() - (shownAt.current ?? 0) < GUARD_MS;
							if (e.detail && isTooSoon) return; // the keyboard's clicks have no `detail`
							setStepped(stepValue(value, step, max));
							onStep(step);
						}}
					>
						{text}
					</button>
				);
			})}
			<span className="sr-only" aria-live="polite">
				{stepped !== null && stepped === value && `${label} ${stepped}`}
			</span>
		</div>
	);
};
