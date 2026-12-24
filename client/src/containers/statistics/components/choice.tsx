interface ChoiceProps<T extends string> {
	/** What the buttons choose, for screen readers. */
	label: string;
	options: { value: T; text: string }[];
	value: T | undefined;
	onChoose: (value: T) => void;
}

/** A row of buttons, one of which is pressed. */
export const Choice = <T extends string>({ label, options, value, onChoose }: ChoiceProps<T>) => (
	<div className="choice" role="group" aria-label={label}>
		{options.map((option) => (
			<button
				key={option.value}
				type="button"
				className="choice__button"
				aria-pressed={option.value === value}
				onClick={() => onChoose(option.value)}
			>
				{option.text}
			</button>
		))}
	</div>
);
