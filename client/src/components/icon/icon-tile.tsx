import type { TargetIcon } from "@/assets/icons/target-icons";

import { Icon, iconMask } from "./icon";

import "./icon-tile.scss";

interface IconTileProps {
	icon: TargetIcon | undefined;
	/** Its first letter stands in for a missing icon. */
	name: string;
	large?: boolean;
}

/** A target's icon in the theme's colour, on a small tile. Only a drawing: the name is beside it, or on its list. */
export const IconTile = ({ icon, name, large }: IconTileProps) => (
	<span className={large ? "icon-tile icon-tile--large" : "icon-tile"} aria-hidden="true">
		{icon ? (
			<span className="icon-tile__image" style={iconMask(icon)}>
				<Icon {...icon} alt="" />
			</span>
		) : (
			<span className="icon-tile__letter" data-letter={[...name][0]?.toUpperCase()} />
		)}
	</span>
);
