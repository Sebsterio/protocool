// Everything that is open belongs to the data the device held when it opened (#222). When any tab empties the database
// (Log out, another user's sign-in, Leave guest mode), this starts the UI over: the open editor, the Undo toast,
// Duplicate's pick and unsaved input all go. A tab in the background can learn of it late; `write` refuses its writes
// until then.
import { holdGeneration, isMadeHere, isUnopenable, watchDevice } from "@/data/device.ts";
import { getNode } from "@/data/meta.ts";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useAlert } from "./alert";

const CLEARED_ELSEWHERE =
	"The data on this device was cleared in another tab. Anything unsaved in this tab is gone.";

/** The data on the device; "unreadable" when the database fails. Undefined while loading. */
type Generation = string | undefined;
const UNREADABLE = "unreadable";

/** `unopened` gives what shows instead of the app when the database can't be opened. */
export function DeviceBoundary({
	children,
	unopened,
}: {
	children: ReactNode;
	unopened: (error: unknown) => ReactNode;
}) {
	const [generation, setGeneration] = useState<Generation>();
	const [openError, setOpenError] = useState<unknown>();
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
				(error) => {
					if (isUnopenable()) setOpenError(error);
					else setGeneration((current) => current ?? UNREADABLE);
				}
			),
		[]
	);

	const shown = useRef<Generation>(undefined);
	useLayoutEffect(() => {
		if (generation === undefined || generation === UNREADABLE) return;
		holdGeneration(generation);
		if (shown.current && shown.current !== generation && !isMadeHere(generation))
			showAlert(CLEARED_ELSEWHERE);
		shown.current = generation;
		return () => holdGeneration(undefined);
	}, [generation, showAlert]);

	if (generation === undefined && openError) return unopened(openError);
	return generation === undefined ? null : <Fragment key={generation}>{children}</Fragment>;
}
