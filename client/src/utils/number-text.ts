/**
 * What a number box takes: digits (full-width ones become plain) and one decimal separator. Anything else, a minus
 * included, is dropped.
 */
export function cleanNumberText(text: string): string {
	const [start = "", separator = "", ...end] = text
		.normalize("NFKC")
		.replace(/[^\d.,]/g, "")
		.split(/([.,])/);
	return start + separator + end.join("").replace(/[.,]/g, "");
}

/** The whole number, from 0 to `max`, that the text of a number box stands for, or undefined without a digit (M-4). */
export function readNumberText(text: string, max = Infinity): number | undefined {
	const cleaned = cleanNumberText(text);
	if (!/\d/.test(cleaned)) return undefined;
	return Math.min(max, Math.round(Number(cleaned.replace(",", "."))));
}
