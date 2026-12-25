// The input types without text of their own to undo
const NO_TEXT = ["button", "checkbox", "color", "file", "radio", "range", "reset", "submit"];

/** A field where the browser's own Ctrl+Z takes back what was typed. */
const isTextField = (element: EventTarget | null | undefined) =>
	element instanceof HTMLInputElement
		? !NO_TEXT.includes(element.type)
		: element instanceof HTMLTextAreaElement ||
			(element instanceof HTMLElement && element.isContentEditable);

// By its letter, wherever the layout has it. A layout without Latin letters has another one there, so then by its place
const isZ = ({ key, code }: KeyboardEvent) =>
	key.toLowerCase() === "z" || (code === "KeyZ" && /^(?!\p{Script=Latin})\p{L}$/u.test(key));

/** A press of Ctrl+Z, or Cmd+Z, outside a text field. Not the repeats of a held key. */
export const isUndoPress = (e: KeyboardEvent) =>
	(e.ctrlKey || e.metaKey) &&
	!e.shiftKey &&
	!e.altKey &&
	!e.repeat &&
	!e.isComposing &&
	isZ(e) &&
	!isTextField(e.composedPath()[0]);

/** The shortcut as the device's keyboard shows it. */
export const undoKeyName = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z");
