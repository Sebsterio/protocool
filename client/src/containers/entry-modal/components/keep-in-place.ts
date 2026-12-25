/** The part of the window's height that a dialog leaves free at the bottom (`max-height` in modal.scss). */
const MARGIN = 0.02;

const topOf = (element: Element) => element.getBoundingClientRect().top;

let reset: (() => void) | undefined;

/** Gives the dialog back to its stylesheet: once nothing needs its place, or when the window changes. */
export const releasePlace = () => {
	reset?.();
	reset = undefined;
	window.removeEventListener("resize", releasePlace);
};

/**
 * Remembers where a box in a dialog is on the screen. Call the result once the content around it has changed: the
 * dialog, which is centred, then keeps its top and grows or shrinks at the bottom, and its content scrolls back to the
 * box as far as it can. So the next tap in the same place finds the box again.
 */
export function holdPlace(box: Element): () => void {
	const card = box.closest<HTMLElement>(".modal__card");
	const menu = box.closest<HTMLElement>(".menu");
	const content = box.closest(".menu__content");
	if (!card || !menu || !content) return () => {};
	const [cardTop, boxTop] = [topOf(card), topOf(box)];
	// On a very low and narrow screen the card scrolls, and it keeps its place by itself (menu.scss)
	if (getComputedStyle(card).overflowY === "auto")
		return () => void (card.scrollTop += topOf(box) - boxTop);
	return () => {
		releasePlace();
		reset = () => {
			menu.style.maxHeight = "";
			card.style.top = "";
		};
		window.addEventListener("resize", releasePlace);
		// The height first, because it moves the centred dialog's top
		const room = window.innerHeight * (1 - MARGIN) - cardTop;
		const excess = card.getBoundingClientRect().height - room;
		if (excess > 0) menu.style.maxHeight = `${menu.getBoundingClientRect().height - excess}px`;
		card.style.top = `${cardTop - topOf(card)}px`;
		content.scrollTop += topOf(box) - boxTop;
	};
}
