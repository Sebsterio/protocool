import { ALERT_ID } from "@/containers/alert/alert";

import { setDialogBack } from "./dialog-history";
import { TOAST_ID } from "./undo-toast";

/**
 * The open dialogs, the last one on top (A-8). Only the top one can be used: the parts of the page marked `data-page`
 * and the dialogs below it are inert. It also owns the alert and the toast, which stay reachable above every
 * dialog, and it alone gets Escape and Back (A-22). This sets the attributes itself, because the dialogs open in
 * different parts of the tree.
 */
interface OpenDialog {
	overlay: HTMLElement;
	card: HTMLElement;
	/** Escape or the browser's Back. */
	onEscape: () => void;
}
const stack: OpenDialog[] = [];

const update = () => {
	const top = stack.at(-1);
	document
		.querySelectorAll("[data-page]")
		.forEach((part) => part.toggleAttribute("inert", top !== undefined));
	for (const dialog of stack) {
		dialog.overlay.toggleAttribute("inert", dialog !== top);
		if (dialog === top) dialog.card.setAttribute("aria-owns", `${ALERT_ID} ${TOAST_ID}`);
		else dialog.card.removeAttribute("aria-owns");
	}
	setDialogBack(top ? top.onEscape : null);
};

// One listener for all of them: with one each, the Escape that closes the top dialog would also reach the next one,
// which is on top by then. A held key repeats, and must not close that one either
const handleKey = (e: KeyboardEvent) => {
	if (e.key === "Escape" && !e.repeat && !e.isComposing) stack.at(-1)?.onEscape();
};

/** Puts a dialog on top; returns how to take it away. */
export const openDialog = (dialog: OpenDialog) => {
	if (!stack.length) document.addEventListener("keydown", handleKey);
	stack.push(dialog);
	update();
	return () => {
		stack.splice(stack.indexOf(dialog), 1);
		if (!stack.length) document.removeEventListener("keydown", handleKey);
		update();
	};
};
