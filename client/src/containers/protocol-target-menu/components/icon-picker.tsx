import { Icon } from "@/components";
import { useIconSet } from "@/containers/icon-set";

import "./icon-picker.scss";

// `icon` is the target's icon key; the picker stores a key too
interface IconPickerProps {
	icon: string;
	setIcon: (icon: string) => void;
	savedIcon: string;
}

export const IconPicker = ({ icon, setIcon, savedIcon }: IconPickerProps) => {
	const iconSet = useIconSet();
	// The target's own icon can be one that the chosen style has no drawing for. It stays while another one is picked
	const keys = iconSet.keys.includes(savedIcon) ? iconSet.keys : [savedIcon, ...iconSet.keys];
	const getClass = (key: string) =>
		"icon-picker__icon" + (icon === key ? " icon-picker__icon--selected" : "");

	return (
		<div className="icon-picker" role="group" aria-label="Icon">
			{keys.map((key) => (
				<button
					type="button"
					aria-pressed={icon === key}
					key={key}
					className={getClass(key)}
					onClick={() => setIcon(key)}
				>
					<Icon {...iconSet.get(key)} name={key} />
				</button>
			))}
		</div>
	);
};

export default IconPicker;
