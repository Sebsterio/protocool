import { useEffect } from "react";

import { isUndoPress } from "@/utils/undo-key";

/** Calls `onUndo` at Ctrl+Z, or Cmd+Z, outside text fields and dialogs, while `isEnabled` (M-33). */
export function useUndoKey(isEnabled: boolean, onUndo: () => void) {
	useEffect(() => {
		if (!isEnabled) return;
		const onKeyDown = (e: KeyboardEvent) => {
			// In a dialog the browser's own Ctrl+Z takes back the typing, also after the focus has left the field
			if (!isUndoPress(e) || document.querySelector(".modal")) return;
			e.preventDefault();
			onUndo();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [isEnabled, onUndo]);
}
