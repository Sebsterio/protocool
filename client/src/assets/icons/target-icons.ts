// The target icons. A target stores a key (`^[a-z0-9-]{1,30}$`, ADR 0021), never an image URL; this maps the key to the
// bundled image and the size it looks right at. An unknown key (from a newer app version, or a hand-made protocol) gets
// the default icon, so nothing breaks. Some icons have a female version, which a device setting chooses (A-26).
import absIcon from "./target/abs.png";
import armsIcon from "./target/arms.png";
import backIcon from "./target/back.png";
import calvesIcon from "./target/calves.png";
import cardioIcon from "./target/cardio.png";
import chestIcon from "./target/chest.png";
import femaleBackIcon from "./target/female/back.svg";
import femaleChestIcon from "./target/female/chest.svg";
import femaleCoreIcon from "./target/female/core.svg";
import femaleGlutesIcon from "./target/female/glutes.svg";
import glutesIcon from "./target/glutes.png";
import quadsIcon from "./target/quads.png";

export interface TargetIcon {
	url: string;
	/** A CSS percentage the image is scaled to inside its box, e.g. "75%". */
	size?: string;
}

const TARGET_ICONS: Record<string, TargetIcon> = {
	cardio: { url: cardioIcon },
	arms: { url: armsIcon, size: "75%" },
	chest: { url: chestIcon },
	core: { url: absIcon, size: "80%" },
	back: { url: backIcon, size: "85%" },
	glutes: { url: glutesIcon, size: "75%" },
	quads: { url: quadsIcon },
	calves: { url: calvesIcon, size: "85%" },
};

/** The icons that differ in the female set; it shares the others. */
const FEMALE_ICONS: Record<string, TargetIcon> = {
	chest: { url: femaleChestIcon, size: "88%" },
	core: { url: femaleCoreIcon, size: "88%" },
	back: { url: femaleBackIcon, size: "88%" },
	glutes: { url: femaleGlutesIcon, size: "88%" },
};

export const DEFAULT_ICON_KEY = "cardio";

export const iconKeys = Object.keys(TARGET_ICONS);

export function getTargetIcon(key: string | undefined, set: "male" | "female"): TargetIcon {
	// Own keys only: a key like "constructor" (valid by the schema) would otherwise find an inherited function
	const known = key && Object.hasOwn(TARGET_ICONS, key) ? key : DEFAULT_ICON_KEY;
	return (set === "female" && FEMALE_ICONS[known]) || TARGET_ICONS[known]!;
}
