/** The part of the window's height that a dialog leaves free at the bottom (`max-height` in modal.scss). */
const MARGIN = 0.02;

const topOf = (element: Element) => element.getBoundingClientRect().top;

/** Gives the dialog back to its stylesheet once the window changes, as when a phone is turned. */
let release: (() => void) | undefined;

const onResize = () => release?.();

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
	return () => {
		release = () => {
			menu.style.maxHeight = "";
			card.style.top = "";
		};
		release();
		window.removeEventListener("resize", onResize);
		window.addEventListener("resize", onResize, { once: true });
		card.style.top = `${cardTop - topOf(card)}px`;
		const excess = card.getBoundingClientRect().bottom - window.innerHeight * (1 - MARGIN);
		if (excess > 0) menu.style.maxHeight = `${menu.getBoundingClientRect().height - excess}px`;
		content.scrollTop += topOf(box) - boxTop;
	};
}
