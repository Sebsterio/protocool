import type { KeyboardEvent } from "react";

const STEPS: Partial<Record<string, { x: number; y: number }>> = {
	ArrowLeft: { x: -1, y: 0 },
	ArrowRight: { x: 1, y: 0 },
	ArrowUp: { x: 0, y: -1 },
	ArrowDown: { x: 0, y: 1 },
};

/** The step of an arrow key, or null for another key. With a modifier it is a shortcut, such as Alt+Left for Back. */
export const arrowStep = ({ key, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) =>
	altKey || ctrlKey || metaKey || shiftKey ? null : (STEPS[key] ?? null);
