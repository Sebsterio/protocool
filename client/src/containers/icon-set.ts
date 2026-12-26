// The target icons that Settings chose (A-26, A-32). A Silhouette or Anatomic set loads apart from the app's code, when it is
// chosen: first the starter protocol's icons, and the rest once a target or a list needs one of them, or the app has started.
import { type Appearance, readAppearance, useAppearance } from "@/data/appearance";
import { useEffect, useSyncExternalStore } from "react";

import { loadTargetIcons } from "@/containers/pages";

import {
	CONTOUR_SETS,
	type IconSet,
	LOADING_ICON,
	LOADING_SET,
	STARTER_KEYS,
	UNKNOWN_ICON,
	toSvgSet,
} from "@/assets/icons/target-icons";

type IconChoice = Pick<Appearance, "iconStyle" | "targetIcons">;
type Body = Appearance["targetIcons"];
type LazyStyle = keyof typeof loadTargetIcons;
type SetKey = `${LazyStyle}-${Body}`;
type Part = keyof (typeof loadTargetIcons)[LazyStyle][Body];
/** A part's icons as SVG text by path, or that it couldn't be loaded. Undefined while it loads. */
type Files = Record<string, string> | "failed";

const sets: Partial<Record<SetKey, IconSet>> = {};
const files: Partial<Record<SetKey, Partial<Record<Part, Files>>>> = {};
const loading: Partial<Record<`${SetKey}-${Part}`, Promise<void>>> = {};
const listeners = new Set<() => void>();
let hasStarted = false;

function setFiles(style: LazyStyle, body: Body, part: Part, loaded: Files) {
	const key: SetKey = `${style}-${body}`;
	const { starter, rest } = (files[key] = { ...files[key], [part]: loaded });
	if (!starter) return;
	if (starter === "failed") sets[key] = CONTOUR_SETS[body];
	else if (rest === "failed") sets[key] = toSvgSet(starter, UNKNOWN_ICON, true);
	else if (rest) sets[key] = toSvgSet({ ...starter, ...rest }, UNKNOWN_ICON);
	else sets[key] = toSvgSet(starter, LOADING_ICON, true);
	for (const listener of listeners) listener();
}

const loadPart = (style: LazyStyle, body: Body, part: Part) =>
	(loading[`${style}-${body}-${part}`] ??= loadTargetIcons[style][body][part]().then(
		(module) => setFiles(style, body, part, module.default),
		() => {
			loading[`${style}-${body}-${part}`] = undefined;
			setFiles(style, body, part, "failed");
		}
	));

/**
 * Loads the chosen set, or only the starter protocol's icons, unless they are here already. After a failure Contour stands
 * in for the set, and a question mark for an icon of the rest, until a later call succeeds.
 */
export async function loadIconSet(
	{ iconStyle, targetIcons: body }: IconChoice,
	needsRest = true
): Promise<void> {
	if (iconStyle === "contour") return;
	await Promise.all([
		loadPart(iconStyle, body, "starter"),
		(needsRest || hasStarted) && loadPart(iconStyle, body, "rest"),
	]);
}

/**
 * Loads the rest of the chosen set once the app has started, and from then on every set whole: a tab on an old version can't
 * load it any more once a new version is in place (A-17).
 */
export function preloadIcons() {
	hasStarted = true;
	void loadIconSet(readAppearance());
}

export function getIconSet({ iconStyle, targetIcons: body }: IconChoice): IconSet {
	return iconStyle === "contour"
		? CONTOUR_SETS[body]
		: (sets[`${iconStyle}-${body}`] ?? LOADING_SET);
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** The set, for drawing these icons, or by default all of them. A placeholder shows for each until it has loaded. */
export function useIconSet(icons?: string[]): IconSet {
	const { iconStyle, targetIcons } = useAppearance();
	const needsRest = !icons || icons.some((key) => key && !STARTER_KEYS.includes(key));
	useEffect(
		() => void loadIconSet({ iconStyle, targetIcons }, needsRest),
		[iconStyle, targetIcons, needsRest]
	);
	return useSyncExternalStore(subscribe, () => getIconSet({ iconStyle, targetIcons }));
}
