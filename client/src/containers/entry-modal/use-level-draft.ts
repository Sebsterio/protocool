import { isSamePart } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";
import { useState } from "react";

import type { CustomInputs } from "./components";

/**
 * The level row's draft (M-15, M-21), for the Entry modal and the quick bar. `level` is the entry's, and `done` the state
 * that a level set now takes.
 */
export function useLevelDraft(target: Target, level: EntryLevel | null, done: boolean) {
	// A custom level, or one the target no longer has, opens in Custom, prefilled with its snapshot (M-21)
	const known = isLevelOf(target, level);
	const [shownLevel, setShownLevel] = useState(level);
	const [custom, setCustom] = useState(() => customInputs(target, level));
	// Custom writes a level only once its inputs differ from the entry's level (M-15, M-21)
	const differsFrom = (other: EntryLevel | null) =>
		custom.intensity !== other?.intensity || custom.recovery !== other?.recovery;
	// The level has changed under the open row: the inputs follow, unless the user has typed in them (M-24)
	if (!isSamePart("level", { level }, { level: shownLevel })) {
		setShownLevel(level);
		if (!differsFrom(shownLevel)) setCustom(customInputs(target, level));
	}
	const changed = differsFrom(level);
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
		/** Custom's button: shows the inputs, or hides them, after `save` when they hold another level (M-15). */
		pressCustom: (save: (level: EntryLevel) => void) => {
			const next = customLevel();
			// Two emptied inputs go back to the stored level
			setCustom({ ...customInputs(target, next ?? level), open: !custom.open });
			if (next) save(next);
		},
		/** Another level was tapped, or this one marked done: what was typed in the inputs goes (M-23). */
		followTap: (tapped: EntryLevel | null) => setCustom(customInputs(target, tapped)),
	};
}

const isLevelOf = (target: Target, level: EntryLevel | null) =>
	!!level?.levelId && target.levels.some((l) => l.id === level.levelId);

const customInputs = (target: Target, level: EntryLevel | null): CustomInputs => ({
	open: !!level && !isLevelOf(target, level),
	intensity: level?.intensity,
	recovery: level?.recovery,
});
