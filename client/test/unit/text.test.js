// cleanInput (client/src/utils/text.ts; truncate is in unit/data/text.test.ts) keeps typed and pasted text within the records' string rule
// (ADR 0032; #162 for notes, #163 for the editors' names, descriptions and labels).
import { isCleanString } from "@app/shared";
import { describe, expect, it } from "vitest";

import { cleanInput } from "@/utils/text";

describe("cleanInput", () => {
	it("single-line text (names, labels) drops every control character, tab and line breaks included", () => {
		const cleaned = cleanInput("a\tb\nc\rd\u0000e\u001ff");
		expect(cleaned).toBe("abcdef");
		expect(isCleanString(cleaned)).toBe(true);
	});

	it("multiline text (descriptions, notes) keeps line feeds and tabs, and turns CRs into line feeds", () => {
		const cleaned = cleanInput("a\tb\r\nc\rd\u0007e", { multiline: true });
		expect(cleaned).toBe("a\tb\nc\nde");
		expect(isCleanString(cleaned, { multiline: true })).toBe(true);
	});

	it("drops lone surrogates and keeps whole emoji", () => {
		expect(cleanInput("x\ud83dy\udca9z 💪")).toBe("xyz 💪");
	});

	it("leaves ordinary text alone", () => {
		expect(cleanInput("Squats – 3×10, ünïcode")).toBe("Squats – 3×10, ünïcode");
	});
});
