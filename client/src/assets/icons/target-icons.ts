// The target icons. A target stores a key (`^[a-z0-9-]{1,30}$`, ADR 0021), never an image URL; an icon set maps the key to
// an image and the size it looks right at. Device settings choose the set, by its style and its body (A-26, A-32). A key
// that the set has no drawing for gets a question mark. It can come from a newer app version or a hand-made protocol.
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

function toIconSet(icons: Map<string, TargetIcon>, missing: TargetIcon): IconSet {
	return { keys: [...icons.keys()], get: (key) => icons.get(key) ?? missing };
}

/** Every style's first file contains the starter protocol's icon keys (P-8). */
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
