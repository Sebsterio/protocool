import { type ReactNode, useId } from "react";

import "./picker.scss";

interface PickerProps<T extends string | number> {
	legend: string;
	options: readonly T[];
	value: T;
	onChange: (value: T) => void;
	label: (value: T) => ReactNode;
}

export function Picker<T extends string | number>({
	legend,
	options,
	value,
	onChange,
	label,
}: PickerProps<T>) {
	const name = useId();
	return (
		<fieldset className="picker">
			<legend>{legend}</legend>
			{options.map((id) => (
				<label key={id} className="picker__item">
					<input
						type="radio"
						name={name}
						value={id}
						checked={value === id}
						onChange={() => onChange(id)}
					/>
					{label(id)}
				</label>
			))}
		</fieldset>
	);
}
