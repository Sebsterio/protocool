import type { PageMenu } from "@/contexts/modal";
import type { Target } from "@/data/protocol-targets";
import type { CSSProperties } from "react";

import Icon from "@/components/icon";

import { getTargetIcon } from "@/assets/icons/target-icons";
import type { TargetIcon } from "@/assets/icons/target-icons";

import "./tracker-target.scss";

// For a skin that draws the icon as a mask, in a colour of its own (ADR 0040)
const iconStyles = ({ url, size }: TargetIcon): CSSProperties & Record<`--${string}`, string> => ({
	"--icon-image": `url("${url}")`,
	"--icon-size": size ?? "100%",
});

export interface TrackerTargetProps {
	protocolId: string;
	target: Target;
	/** The name always shows, next to the icon (T-4). */
	isExpanded: boolean;
	/** The row has room for the icon alone (T-4, A-20). */
	isLow: boolean;
	/** The selected cell is in this row (T-17). */
	isSelected: boolean;
	openModal: (menu: PageMenu) => void;
	/** Duplicate's pick mode is on: the header does nothing (T-5). */
	isPickingDate: boolean;
	/** Tab reaches this header; the arrow keys reach the others (T-12). */
	isTabStop: boolean;
	onFocus: () => void;
}

export const TrackerTarget = ({
	protocolId,
	target,
	isExpanded,
	isLow,
	isSelected,
	openModal,
	isPickingDate,
	isTabStop,
	onFocus,
}: TrackerTargetProps) => {
	const { id, icon, name } = target;
	const iconImage = icon && getTargetIcon(icon);

	let nameClass = "tracker-target__name";
	if (icon) nameClass += " tracker-target__name--small";

	let buttonClass = "tracker-target";
	if (isSelected) buttonClass += " tracker-target--selected";
	if (isExpanded) buttonClass += " tracker-target--expanded";
	else if (isSelected && !isLow) buttonClass += " tracker-target--named";
	else if (!isSelected && isLow && icon) buttonClass += " tracker-target--icon-only";

	return (
		<button
			type="button"
			aria-label={`Edit ${name}`}
			aria-disabled={isPickingDate || undefined}
			className={buttonClass}
			tabIndex={isTabStop ? 0 : -1}
			onFocus={onFocus}
			onClick={
				isPickingDate
					? undefined
					: () => openModal({ mode: "protocol-target", protocolId, targetId: id })
			}
		>
			{iconImage && (
				<span className="tracker-target__icon" style={iconStyles(iconImage)}>
					<Icon {...iconImage} alt="" />
				</span>
			)}

			<span className={nameClass}>{name}</span>
		</button>
	);
};

export default TrackerTarget;
