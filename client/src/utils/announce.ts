/** The region that screen readers listen to. It is in the page from the start: a region that comes with its text isn't reliably read. */
export const ANNOUNCER_ID = "announcer";

/** Then the text goes, or a user who reads through the page would find it there. Long enough to be noticed. */
const CLEAR_MS = 3000;
let clearing: ReturnType<typeof setTimeout> | undefined;

/** Has a screen reader say the text, after what it is saying. */
export function announce(text: string) {
	const region = document.getElementById(ANNOUNCER_ID);
	if (!region) return;
	clearTimeout(clearing);
	// The same text again is no change, so it isn't read. A no-break space at the end isn't heard
	region.textContent = region.textContent === text ? `${text}\u00A0` : text;
	clearing = setTimeout(() => (region.textContent = ""), CLEAR_MS);
}
