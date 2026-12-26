import { groupIconKeys, libraryIconKeys } from "@/data/target-library";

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
	// While icons are still loading, all of them have their places already, so that nothing moves under a press (A-32)
	const known = iconSet.isPartial ? libraryIconKeys() : iconSet.keys;
	// The target's own icon can be one that the chosen style has no drawing for. It stays while another one is picked
	const keys = known.includes(savedIcon) ? known : [savedIcon, ...known];
	const getClass = (key: string) =>
		"icon-picker__icon" + (icon === key ? " icon-picker__icon--selected" : "");

	return (
		<div className="icon-picker" role="group" aria-label="Icon">
			{groupIconKeys(keys).map(({ category, icons }) => (
				<div key={category} role="group" aria-label={category ?? "Other"}>
					{category && <h3 className="icon-picker__category">{category}</h3>}
					{icons.map(({ key, name }) => (
						<button
							type="button"
							aria-pressed={icon === key}
							key={key}
							className={getClass(key)}
							title={name}
							onClick={() => setIcon(key)}
						>
							<Icon {...iconSet.get(key)} name={name} />
						</button>
					))}
				</div>
			))}
		</div>
	);
};

export default IconPicker;
