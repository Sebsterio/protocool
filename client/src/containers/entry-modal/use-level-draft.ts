import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";
import { useState } from "react";

import type { CustomInputs } from "./components";

/**
 * The level row's draft (M-15, M-21), for the Entry modal and the quick bar. `level` is the stored one that the row opened
 * on, and `done` the state that a level set now takes.
 */
export function useLevelDraft(target: Target, level: EntryLevel | null, done: boolean) {
	// A custom level, or one the target no longer has, opens in Custom, prefilled with its snapshot (M-21)
	const known = !!level?.levelId && target.levels.some((l) => l.id === level.levelId);
	const [customOpening] = useState<CustomInputs>(() => ({
		open: !!level && !known,
		intensity: level?.intensity,
		recovery: level?.recovery,
	}));
	const [custom, setCustom] = useState(customOpening);
	// Custom writes a level only once its inputs differ from how they opened (M-15, M-21)
	const changed =
		custom.intensity !== customOpening.intensity || custom.recovery !== customOpening.recovery;
	const customLevel = (): EntryLevel | undefined => {
		if (!custom.open || !changed) return undefined;
		const { intensity, recovery } = custom;
		if (intensity === undefined && recovery === undefined) return undefined;
		return { intensity: intensity ?? 0, recovery: recovery ?? 0, done };
	};
	return {
		known,
		custom,
		setCustom,
		customLevel,
		/** Custom's button: `save` when its inputs changed, or else it shows or hides them. */
		pressCustom: (save: () => void) => {
			if (custom.open && changed) save();
			else setCustom({ ...custom, open: !custom.open });
		},
		discardCustom: () => setCustom({ ...customOpening, open: false }),
	};
}
