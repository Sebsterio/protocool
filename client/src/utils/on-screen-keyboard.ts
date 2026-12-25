/** A keyboard covers more than this part of the page's height. The browser's own bars, which come and go too, cover less. */
const MIN_PART = 0.2;

const NO_TEXT = ["button", "checkbox", "color", "file", "radio", "range", "reset", "submit"];

const takesText = (element: Element | null) =>
	element instanceof HTMLTextAreaElement ||
	(element instanceof HTMLInputElement && !NO_TEXT.includes(element.type));

/**
 * Whether a phone's on-screen keyboard is open for a text field. The focus alone doesn't tell: on Android, Back closes the
 * keyboard, and the field keeps the focus.
 */
export const isKeyboardOpen = () => {
	const view = window.visualViewport;
	if (!view || !takesText(document.activeElement)) return false;
	return view.height * view.scale < document.documentElement.clientHeight * (1 - MIN_PART);
};
