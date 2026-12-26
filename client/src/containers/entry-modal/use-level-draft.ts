import { isSamePart } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryLevel } from "@app/shared";
import { useState } from "react";

import type { CustomInputs } from "./components";
import { isUnrated } from "./entry-modal.utils";

/**
 * The level row's draft (M-15, M-21), for the Entry modal and the quick bar. `level` is the entry's, and `done` the state
 * that a level set now takes.
 */
export function useLevelDraft(target: Target, level: EntryLevel | null, done: boolean) {
	// A custom level, or one the target no longer has, opens in Custom, prefilled with its snapshot (M-21), except Done's own (Q-7)
	const known = isLevelOf(target, level);
	const [shownLevel, setShownLevel] = useState(level);
	const [custom, setCustom] = useState(() => customInputs(target, level));
	// Custom writes a level only once its inputs differ from the entry's level (M-15, M-21)
	const differsFrom = (other: EntryLevel | null) =>
		custom.intensity !== other?.intensity || custom.recovery !== other?.recovery;
	// The level has changed under the open row: the inputs follow, unless the user has typed in them (M-24)
	if (!isSamePart("level", { level }, { level: shownLevel })) {
		setShownLevel(level);
		if (!differsFrom(shownLevel)) {
			// Hidden inputs stay hidden: the user can be about to tap a level
			const next = customInputs(target, level);
			setCustom({ ...next, open: custom.open && next.open });
		}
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
		/** What the quick bar's tick stores (Q-8): unchanged inputs keep the level, and mark a planned one done. */
		confirmedLevel: (): EntryLevel | undefined =>
			changed ? customLevel() : level && done && !level.done ? { ...level, done } : undefined,
		/** Custom's button shows or hides the inputs. `saved` is the level that they have just set (M-15). */
		toggleCustom: (saved?: EntryLevel) =>
			// Two emptied inputs go back to the stored level
			setCustom({ ...customInputs(target, saved ?? level), open: !custom.open }),
		/** Another level was tapped, or this one marked done: what was typed in the inputs goes (M-23). */
		followTap: (tapped: EntryLevel | null) => setCustom(customInputs(target, tapped)),
	};
}

const isLevelOf = (target: Target, level: EntryLevel | null) =>
	!!level?.levelId && target.levels.some((l) => l.id === level.levelId);

const customInputs = (target: Target, level: EntryLevel | null): CustomInputs => ({
	// Done's own level opens on the buttons, so that a real one is a tap away (Q-7)
	open: !!level && !isLevelOf(target, level) && !isUnrated(level),
	intensity: level?.intensity,
	recovery: level?.recovery,
});
