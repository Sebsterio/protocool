import { Icon } from "@/components";

import { TARGET_ICONS, iconKeys } from "@/assets/icons/target-icons";

import "./icon-picker.scss";

// `icon` is the target's icon key; the picker stores a key too
interface IconPickerProps {
	icon: string;
	setIcon: (icon: string) => void;
}

export const IconPicker = ({ icon, setIcon }: IconPickerProps) => {
	const getClass = (key: string) =>
		"icon-picker__icon" + (icon === key ? " icon-picker__icon--selected" : "");

	return (
		<div className="icon-picker" role="group" aria-label="Icon">
			{iconKeys.map((key) => (
				<button
					type="button"
					aria-pressed={icon === key}
					key={key}
					className={getClass(key)}
					onClick={() => setIcon(key)}
				>
					<Icon {...TARGET_ICONS[key]} name={key} />
				</button>
			))}
		</div>
	);
};

export default IconPicker;
