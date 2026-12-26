// The target icons that Settings chose (A-26, A-32). Each full set loads apart from the app's code, when it is chosen.
import { type Appearance, useAppearance } from "@/data/appearance";
import { useEffect, useSyncExternalStore } from "react";

import { loadTargetIcons } from "@/containers/pages";

import { CONTOUR_SETS, type IconSet, LOADING_SET, toSvgSet } from "@/assets/icons/target-icons";

type IconChoice = Pick<Appearance, "iconStyle" | "targetIcons">;
type Body = Appearance["targetIcons"];

type SetKey = `${keyof typeof loadTargetIcons}-${Body}`;
const sets: Partial<Record<SetKey, IconSet>> = {};
const loading: Partial<Record<SetKey, Promise<void>>> = {};
const listeners = new Set<() => void>();

function setIcons(key: SetKey, set: IconSet) {
	sets[key] = set;
	for (const listener of listeners) listener();
}

/** Loads the chosen set, unless it is here already. After a failure Contour stands in, until a later call succeeds. */
export function loadIconSet({ iconStyle, targetIcons: body }: IconChoice): Promise<void> {
	if (iconStyle === "contour") return Promise.resolve();
	const key: SetKey = `${iconStyle}-${body}`;
	return (loading[key] ??= loadTargetIcons[iconStyle][body]().then(
		({ default: files }) => setIcons(key, toSvgSet(files)),
		() => {
			loading[key] = undefined;
			setIcons(key, CONTOUR_SETS[body]);
		}
	));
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

/** The icons are blank until their set has loaded. */
export function useIconSet(): IconSet {
	const { iconStyle, targetIcons } = useAppearance();
	useEffect(() => void loadIconSet({ iconStyle, targetIcons }), [iconStyle, targetIcons]);
	return useSyncExternalStore(subscribe, () => getIconSet({ iconStyle, targetIcons }));
}
