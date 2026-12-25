/** What a number box takes: digits and one decimal separator. Other keys, a minus included, do nothing. */
export function cleanNumberText(text: string): string {
	const [start = "", ...rest] = text.replace(/[^\d.,]/g, "").split(/([.,])/);
	const [separator = "", ...end] = rest;
	return start + separator + end.join("").replace(/[.,]/g, "");
}

/** The whole number, from 0 to `max`, that the text of a number box stands for, or undefined without a digit (M-4). */
export function readNumberText(text: string, max = Infinity): number | undefined {
	if (!/\d/.test(text)) return undefined;
	return Math.min(max, Math.round(Number(text.replace(",", "."))));
}
