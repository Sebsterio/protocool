// The target icons that Settings chose (A-26, A-32). A Silhouette set loads apart from the app's code, when it is chosen.
import { type Appearance, useAppearance } from "@/data/appearance";
import { useEffect, useSyncExternalStore } from "react";

import { loadSilhouettes } from "@/containers/pages";

import {
	CONTOUR_SETS,
	type IconSet,
	LOADING_SET,
	toSilhouetteSet,
} from "@/assets/icons/target-icons";

type IconChoice = Pick<Appearance, "iconStyle" | "targetIcons">;
type Body = Appearance["targetIcons"];

const silhouettes: Partial<Record<Body, IconSet>> = {};
const loading: Partial<Record<Body, Promise<void>>> = {};
const listeners = new Set<() => void>();

function setSilhouettes(body: Body, set: IconSet) {
	silhouettes[body] = set;
	for (const listener of listeners) listener();
}

/** Loads the chosen set, unless it is here already. After a failure Contour stands in, until a later call succeeds. */
export function loadIconSet({ iconStyle, targetIcons: body }: IconChoice): Promise<void> {
	if (iconStyle === "contour") return Promise.resolve();
	return (loading[body] ??= loadSilhouettes[body]().then(
		({ default: files }) => setSilhouettes(body, toSilhouetteSet(files)),
		() => {
			loading[body] = undefined;
			setSilhouettes(body, CONTOUR_SETS[body]);
		}
	));
}

export function getIconSet({ iconStyle, targetIcons: body }: IconChoice): IconSet {
	return iconStyle === "contour" ? CONTOUR_SETS[body] : (silhouettes[body] ?? LOADING_SET);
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
