// The target icons. A target stores a key (`^[a-z0-9-]{1,30}$`, ADR 0021), never an image URL; an icon set maps the key to
// an image and the size it looks right at. Device settings choose the set, by its style and its body (A-26, A-32). A key
// that the set has no drawing for gets a question mark, so nothing breaks: Contour has only a few icons, and a key can
// also come from a newer app version or a hand-made protocol.
//
// Contour is part of the app's code. A Silhouette or Anatomic set is two lazy files, the starter protocol's icons and the
// others, instead of 164 images: the service worker would fetch those one after another, and their addresses alone would
// exceed the budget of the first load (ADR 0031).
import femaleBackIcon from "./target/contour/female/back.svg?no-inline";
import femaleChestIcon from "./target/contour/female/chest.svg?no-inline";
import femaleCoreIcon from "./target/contour/female/core.svg?no-inline";
import femaleGlutesIcon from "./target/contour/female/glutes.svg?no-inline";
import absIcon from "./target/contour/male/abs.png";
import armsIcon from "./target/contour/male/arms.png";
import backIcon from "./target/contour/male/back.png";
import calvesIcon from "./target/contour/male/calves.png";
import cardioIcon from "./target/contour/male/cardio.png";
import chestIcon from "./target/contour/male/chest.png";
import glutesIcon from "./target/contour/male/glutes.png";
import quadsIcon from "./target/contour/male/quads.png";
import unknownIcon from "./target/unknown.svg";

export interface TargetIcon {
	url: string;
	/** A CSS percentage the image is scaled to inside its box, e.g. "75%". */
	size?: string;
}

export interface IconSet {
	/** The keys it has a drawing for. */
	keys: string[];
	/** It will have more, or some couldn't be loaded: `keys` isn't the style's whole list. */
	isPartial?: boolean;
	get: (key: string) => TargetIcon;
}

export const DEFAULT_ICON_KEY = "cardio";

export const UNKNOWN_ICON: TargetIcon = { url: unknownIcon, size: "85%" };

function toIconSet(icons: Map<string, TargetIcon>, missing = UNKNOWN_ICON): IconSet {
	return { keys: [...icons.keys()], get: (key) => icons.get(key) ?? missing };
}

const CONTOUR_ICONS: Record<string, TargetIcon> = {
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
const FEMALE_CONTOUR_ICONS: Record<string, TargetIcon> = {
	chest: { url: femaleChestIcon, size: "88%" },
	core: { url: femaleCoreIcon, size: "88%" },
	back: { url: femaleBackIcon, size: "88%" },
	glutes: { url: femaleGlutesIcon, size: "88%" },
};

/** By body. */
export const CONTOUR_SETS = {
	male: toIconSet(new Map(Object.entries(CONTOUR_ICONS))),
	female: toIconSet(new Map(Object.entries({ ...CONTOUR_ICONS, ...FEMALE_CONTOUR_ICONS }))),
};

/** The icons in the first file of a Silhouette or Anatomic set: the starter protocol's (P-8). */
export const STARTER_KEYS = [
	"balance",
	"back",
	"biceps",
	"calves",
	"cardio",
	"chest",
	"core",
	"glutes",
	"hamstrings",
	"mobility",
	"quads",
	"shoulders",
	"stretching",
	"triceps",
	"walking",
];

const toUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** Three faint dots, in the place of every icon that is still loading (A-32). */
export const LOADING_ICON: TargetIcon = {
	url: toUrl(
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g opacity=".4"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g></svg>'
	),
};
export const LOADING_SET: IconSet = { keys: [], isPartial: true, get: () => LOADING_ICON };

/** The set of the lazy files' icons (`silhouette-male.ts`): SVG text by path. `missing` stands for every other key. */
export function toSvgSet(
	files: Record<string, string>,
	missing: TargetIcon,
	isPartial = false
): IconSet {
	const icons = Object.entries(files).map(([path, svg]): [string, TargetIcon] => [
		path.slice(path.lastIndexOf("/") + 1, -".svg".length),
		{ url: toUrl(svg) },
	]);
	return { ...toIconSet(new Map(icons), missing), isPartial };
}
