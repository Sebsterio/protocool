// Everything that is open belongs to the data the device held when it opened (#222). When any tab empties the database
// (Log out, another user's sign-in, Leave guest mode), this starts the UI over: the open editor, the Undo toast,
// Duplicate's pick and unsaved input all go. A tab in the background can learn of it late; `write` refuses its writes
// until then.
import { holdGeneration, isMadeHere, isStorageBlocked, watchDevice } from "@/data/device.ts";
import { getNode } from "@/data/meta.ts";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useAlert } from "./alert";

const CLEARED_ELSEWHERE =
	"The data on this device was cleared in another tab. Anything unsaved in this tab is gone.";

/** The data on the device; "unreadable" when the database fails, "blocked" when the browser allows none. Undefined while
 * loading. */
type Generation = string | undefined;
const UNREADABLE = "unreadable";
const BLOCKED = "blocked";

/** `blocked` shows instead of the app when the browser lets it store nothing. */
export function DeviceBoundary({ children, blocked }: { children: ReactNode; blocked: ReactNode }) {
	const [generation, setGeneration] = useState<Generation>();
	const { showAlert } = useAlert();

	useEffect(
		() =>
			watchDevice(
				(device) => {
					if (device.generation) setGeneration(device.generation);
					// The first start: naming the data brings the next call. A failure shows in the parts that read the database
					else getNode().catch(() => setGeneration(UNREADABLE));
				},
				// What is on screen stays; at the start, the parts that read the database show the failure themselves (A-4)
				(error) =>
					setGeneration((current) => current ?? (isStorageBlocked(error) ? BLOCKED : UNREADABLE))
			),
		[]
	);

	const shown = useRef<Generation>(undefined);
	useLayoutEffect(() => {
		if (generation === undefined || generation === UNREADABLE || generation === BLOCKED) return;
		holdGeneration(generation);
		if (shown.current && shown.current !== generation && !isMadeHere(generation))
			showAlert(CLEARED_ELSEWHERE);
		shown.current = generation;
		return () => holdGeneration(undefined);
	}, [generation, showAlert]);

	if (generation === BLOCKED) return blocked;
	return generation === undefined ? null : <Fragment key={generation}>{children}</Fragment>;
}
