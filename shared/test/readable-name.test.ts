import { isReadableName } from "@app/shared";
import { expect, it } from "vitest";

it.each([
	"Ann",
	"5",
	"דנה",
	"Ann \u200Eדנה\u200E",
	"\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", // a family: one sign out of three
	"می\u200Cخواهم", // the non-joiner belongs to the word
])("#423: %s is a name that others can read", (name) => {
	expect(isReadableName(name)).toBe(true);
});

it.each([
	["nothing", ""],
	["spaces", " \t\u00A0"],
	["a zero-width space", "\u200B"],
	["a blank Braille pattern", "\u2800"],
	["a Hangul filler", "\u3164"],
	["an annotation mark", "\uFFF9"],
	["a null notehead", "\u{1D159}"],
	["an unassigned character", "\u0378"],
	["an override inside", "Ann\u202ESmith"],
	["an isolate around it", "\u2067Ann\u2069"],
])("#423: %s is not", (_what, name) => {
	expect(isReadableName(name)).toBe(false);
});
