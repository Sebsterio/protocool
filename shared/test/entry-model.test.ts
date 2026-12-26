// M4a acceptance tests (#160) for the record shapes of the entry model (ADR 0032, docs/spec): the schema rules that
// #161 built.
import {
	ArchivedTargetData,
	Change,
	EntryData,
	ProtocolData,
	PublicProtocol,
	isCleanString,
} from "@app/shared";
import { describe, expect, it } from "vitest";

const TARGET = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const line = (values: Record<string, unknown> = { "m-sets": 3 }, done = true) => ({
	values,
	done,
});
const entry = (details: unknown[], overrides: Record<string, unknown> = {}) => ({
	date: "2026-12-05",
	targetId: TARGET,
	details,
	level: null,
	...overrides,
});
const accepted = (data: unknown) => EntryData.safeParse(data).success;

describe("ADR 0032: the day of an entry", () => {
	it.each([
		["2028-02-29", true],
		["2026-02-29", false],
		["2026-02-30", false],
		["2026-13-01", false],
		["2026-1-1", false],
	])("#423: %s is a date: %s", (date, isDate) => {
		expect(accepted(entry([line()], { date }))).toBe(isDate);
	});
});

describe("M-4: the lines of an entry", () => {
	it("M-4: an entry holds at most 20 lines", () => {
		const lines = (count: number) => Array.from({ length: count }, (_, i) => line({ "m-sets": i }));
		expect(accepted(entry(lines(1)))).toBe(true);
		expect(accepted(entry(lines(20)))).toBe(true);
		expect(accepted(entry(lines(21)))).toBe(false);
		expect(accepted(entry(lines(50)))).toBe(false);
	});

	it("M-4: a number value is a whole number, up to a large number's 99,999", () => {
		const withValue = (value: unknown) => entry([line({ "m-sets": value })]);
		expect(accepted(withValue(0))).toBe(true);
		expect(accepted(withValue(7))).toBe(true);
		expect(accepted(withValue(99_999))).toBe(true);
		expect(accepted(withValue(100_000))).toBe(false);
		expect(accepted(withValue(-1))).toBe(false);
		expect(accepted(withValue(1.5))).toBe(false);
		expect(accepted(withValue(Number.NaN))).toBe(false);
	});

	it("M-4: a checkbox value is a boolean, and a line is a log (done) or a plan", () => {
		expect(
			accepted(entry([line({ "m-done": true }, true), line({ "m-done": false }, false)]))
		).toBe(true);
		expect(accepted(entry([line({ "m-done": "yes" })]))).toBe(false);
		expect(accepted(entry([{ values: { "m-sets": 3 } }]))).toBe(false);
	});

	it("M-4: a line can lack a value for a metric (an emptied number box)", () => {
		expect(accepted(entry([line({}, false)]))).toBe(true);
	});

	it("M-4: the pushed change holds the same limits (20 lines ok, 21 not)", () => {
		const change = (count: number) => ({
			type: "entry",
			id: `2026-12-05:${TARGET}`,
			hlc: "001796358870123:00000:0123456789abcdef",
			deleted: false,
			data: entry(Array.from({ length: count }, () => line())),
		});
		expect(Change.safeParse(change(20)).success).toBe(true);
		expect(Change.safeParse(change(21)).success).toBe(false);
	});
});

const level = { id: "l-1", label: "Hard", intensity: 3, recovery: 2 };
const metric = { id: "m-sets", label: "sets", type: "number", default: 3 };
const protocolWith = (overrides: Record<string, unknown>) => ({
	name: "Mine",
	description: "",
	targets: [{ id: TARGET, name: "Arms", icon: "arms", levels: [], metrics: [], ...overrides }],
	sources: [],
});
const protocolAccepted = (data: unknown) => ProtocolData.safeParse(data).success;

describe("P-29: a target needs a level or a metric", () => {
	it("P-29: a target with neither a level nor a metric is refused", () => {
		// The valid cases come first: today's strict schema refuses the new shape whatever the target holds
		expect(protocolAccepted(protocolWith({ levels: [level] }))).toBe(true);
		expect(protocolAccepted(protocolWith({ levels: [], metrics: [] }))).toBe(false);
	});

	it("P-29: a target with only a level is accepted", () => {
		expect(protocolAccepted(protocolWith({ levels: [level], metrics: [] }))).toBe(true);
	});

	it("P-29: a target with only a metric is accepted", () => {
		expect(protocolAccepted(protocolWith({ levels: [], metrics: [metric] }))).toBe(true);
	});

	it("P-29: one empty target among valid ones refuses the whole protocol", () => {
		const good = { id: TARGET, name: "Arms", icon: "arms", levels: [level], metrics: [] };
		const empty = {
			id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
			name: "Legs",
			icon: "legs",
			levels: [],
			metrics: [],
		};
		expect(protocolAccepted({ name: "Mine", description: "", targets: [good], sources: [] })).toBe(
			true
		);
		expect(
			protocolAccepted({ name: "Mine", description: "", targets: [good, empty], sources: [] })
		).toBe(false);
	});
});

const level2 = { id: "l-2", label: "Easy", intensity: 1, recovery: 0 };
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const source = (n = 0, allowRepublish = true) => ({
	id: `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, "0")}`,
	name: "Source",
	author: "Ann",
	allowRepublish,
});
const protocol = (overrides: Record<string, unknown> = {}) => ({
	name: "Mine",
	description: "",
	targets: [{ id: TARGET, name: "Arms", icon: "arms", levels: [level], metrics: [] }],
	sources: [],
	...overrides,
});

describe("M-3 and M-22: notes and empty entries", () => {
	it("M-3: notes are 1 to 1000 characters", () => {
		expect(accepted(entry([line()], { notes: "x" }))).toBe(true);
		expect(accepted(entry([line()], { notes: "x".repeat(1000) }))).toBe(true);
		expect(accepted(entry([line()], { notes: "" }))).toBe(false);
		expect(accepted(entry([line()], { notes: "x".repeat(1001) }))).toBe(false);
	});

	it("M-22: a live entry with no lines, no level and no notes is refused", () => {
		expect(accepted(entry([]))).toBe(false);
		expect(accepted(entry([], { notes: "   \n\t" }))).toBe(false);
		expect(accepted(entry([], { notes: "Felt good" }))).toBe(true);
		expect(accepted(entry([], { level: { intensity: 0, recovery: 0, done: false } }))).toBe(true);
		expect(accepted(entry([line({}, false)]))).toBe(true);
	});

	it("M-22: whitespace-only notes are refused, next to a line or a level too", () => {
		expect(accepted(entry([line()], { notes: " " }))).toBe(false);
		expect(accepted(entry([line()], { notes: "\n\t " }))).toBe(false);
		expect(
			accepted(entry([], { level: { intensity: 1, recovery: 1, done: true }, notes: " " }))
		).toBe(false);
		expect(accepted(entry([line()], { notes: " x " }))).toBe(true);
	});

	it("M-14: the level is null or a snapshot with whole intensity 0-10 and recovery 0-14", () => {
		const withLevel = (l: unknown) => entry([line()], { level: l });
		expect(accepted(withLevel(null))).toBe(true);
		expect(accepted(withLevel({ levelId: "l-1", intensity: 10, recovery: 14, done: true }))).toBe(
			true
		);
		expect(accepted(withLevel({ intensity: 0, recovery: 0, done: false }))).toBe(true);
		expect(accepted(withLevel({ intensity: 11, recovery: 0, done: false }))).toBe(false);
		expect(accepted(withLevel({ intensity: 1, recovery: 15, done: false }))).toBe(false);
		expect(accepted(withLevel({ intensity: 1, recovery: 1 }))).toBe(false);
		expect(accepted(withLevel({ intensity: 1, recovery: 1, done: false, extra: 1 }))).toBe(false);
	});

	it("M-4: a line holds at most 3 values", () => {
		expect(accepted(entry([line({ a: 1, b: 2, c: true })]))).toBe(true);
		expect(accepted(entry([line({ a: 1, b: 2, c: true, d: 4 })]))).toBe(false);
	});
});

describe("ADR 0032: level and metric ids", () => {
	// A line's values are keyed by metric id, so an inherited name would read as a value the line doesn't have
	it("ADR 0032: an id that every object inherits is refused", () => {
		for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
			expect(protocolAccepted(protocolWith({ metrics: [{ ...metric, id }] }))).toBe(false);
			expect(protocolAccepted(protocolWith({ levels: [{ ...level, id }] }))).toBe(false);
		}
		expect(protocolAccepted(protocolWith({ metrics: [{ ...metric, id: "Constructor_2" }] }))).toBe(
			true
		);
	});

	it("ADR 0032: an entry's line can't key a value, nor its level name a level, by such an id", () => {
		expect(accepted(entry([{ values: { constructor: 1 }, done: true }]))).toBe(false);
		expect(accepted(entry([{ values: { toString: true }, done: true }]))).toBe(false);
		const levelNamed = (levelId: string) => ({ levelId, intensity: 2, recovery: 1, done: true });
		expect(accepted(entry([], { level: levelNamed("valueOf") }))).toBe(false);
		expect(accepted(entry([], { level: levelNamed("l-1") }))).toBe(true);
	});
});

describe("ADR 0032: the string rule", () => {
	it("ADR 0032: isCleanString refuses control characters and lone surrogates", () => {
		expect(isCleanString("Arms \u00e9\u3042\u{1F4AA}")).toBe(true);
		for (const bad of [
			"a\u0000b",
			"a\u001fb",
			"a\nb",
			"a\tb",
			"a\rb",
			"\ud800",
			"a\udc00b",
			"\ud83d",
		]) {
			expect(isCleanString(bad)).toBe(false);
		}
	});

	it("ADR 0032: line feed and tab are allowed in multiline text only, other control characters never", () => {
		expect(isCleanString("a\nb\tc", { multiline: true })).toBe(true);
		expect(isCleanString("a\rb", { multiline: true })).toBe(false);
		expect(isCleanString("a\u0000b", { multiline: true })).toBe(false);
		expect(isCleanString("a\u0008b", { multiline: true })).toBe(false);
		expect(isCleanString("\ud800", { multiline: true })).toBe(false);
	});

	it("ADR 0032: names and labels refuse them, descriptions and notes allow line feed and tab", () => {
		const target = (overrides: Record<string, unknown>) => ({
			id: TARGET,
			name: "Arms",
			icon: "arms",
			levels: [level],
			metrics: [],
			...overrides,
		});
		const withTarget = (overrides: Record<string, unknown>) =>
			protocol({ targets: [target(overrides)] });
		expect(protocolAccepted(withTarget({ description: "a\nb\tc" }))).toBe(true);
		expect(protocolAccepted(withTarget({ description: "a\u0000b" }))).toBe(false);
		expect(protocolAccepted(withTarget({ description: "\ud800" }))).toBe(false);
		expect(protocolAccepted(withTarget({ name: "A\nB" }))).toBe(false);
		expect(protocolAccepted(withTarget({ levels: [{ ...level, label: "A\u0001" }] }))).toBe(false);
		expect(protocolAccepted(withTarget({ metrics: [{ ...metric, label: "A\tB" }] }))).toBe(false);
		expect(protocolAccepted(protocol({ name: "A\u0000" }))).toBe(false);
		expect(protocolAccepted(protocol({ description: "a\nb" }))).toBe(true);
		expect(protocolAccepted(protocol({ description: "a\u001fb" }))).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), name: "a\u0000" }] }))).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), author: "a\ud800" }] }))).toBe(
			false
		);
		expect(accepted(entry([line()], { notes: "a\nb\tc" }))).toBe(true);
		expect(accepted(entry([line()], { notes: "a\u0000b" }))).toBe(false);
		expect(accepted(entry([line()], { notes: "\udc00" }))).toBe(false);
	});
});

describe("P-14, P-19, P-25, P-27 and P-28: protocols", () => {
	it("P-19: target ids are unique in a protocol", () => {
		const t = (id: string) => ({ id, name: "Arms", icon: "arms", levels: [level], metrics: [] });
		expect(protocolAccepted(protocol({ targets: [t(TARGET), t(OTHER)] }))).toBe(true);
		expect(protocolAccepted(protocol({ targets: [t(TARGET), t(TARGET)] }))).toBe(false);
	});

	it("P-28: level ids are unique in a target, and a target has at most 6 levels", () => {
		expect(protocolAccepted(protocolWith({ levels: [level, level2] }))).toBe(true);
		expect(protocolAccepted(protocolWith({ levels: [level, { ...level2, id: level.id }] }))).toBe(
			false
		);
		const levels = (n: number) => Array.from({ length: n }, (_, i) => ({ ...level, id: `l${i}` }));
		expect(protocolAccepted(protocolWith({ levels: levels(6) }))).toBe(true);
		expect(protocolAccepted(protocolWith({ levels: levels(7) }))).toBe(false);
	});

	it("P-27: metric ids are unique in a target, and a target has at most 3 metrics", () => {
		const metrics = (n: number) =>
			Array.from({ length: n }, (_, i) => ({ ...metric, id: `m${i}` }));
		expect(protocolAccepted(protocolWith({ metrics: metrics(3) }))).toBe(true);
		expect(protocolAccepted(protocolWith({ metrics: metrics(4) }))).toBe(false);
		expect(protocolAccepted(protocolWith({ metrics: [metric, metric] }))).toBe(false);
	});

	it("P-27: a large number's default is a whole number from 0 to 99,999", () => {
		const accepts = (value: unknown) =>
			protocolAccepted(
				protocolWith({
					metrics: [{ id: "a", label: "steps", type: "large-number", default: value }],
				})
			);
		expect([0, 1000, 99_999].map(accepts)).toEqual([true, true, true]);
		expect([100_000, -1, 1.5, true, undefined].map(accepts)).toEqual(Array(5).fill(false));
	});

	it("P-27: a metric has a required default that matches its type", () => {
		const withMetric = (m: unknown) => protocolWith({ metrics: [m] });
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: 0 }))
		).toBe(true);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: 999 }))
		).toBe(true);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Done", type: "checkbox", default: false }))
		).toBe(true);
		expect(protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number" }))).toBe(false);
		expect(protocolAccepted(withMetric({ id: "a", label: "Done", type: "checkbox" }))).toBe(false);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: true }))
		).toBe(false);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Done", type: "checkbox", default: 1 }))
		).toBe(false);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: 1000 }))
		).toBe(false);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: 1.5 }))
		).toBe(false);
		expect(
			protocolAccepted(withMetric({ id: "a", label: "Sets", type: "number", default: -1 }))
		).toBe(false);
		expect(protocolAccepted(withMetric({ id: "a", label: "Sets", type: "text", default: 1 }))).toBe(
			false
		);
	});

	it("P-27: a metric label is 1 to 30 characters", () => {
		const withLabel = (label: string) => protocolWith({ metrics: [{ ...metric, label }] });
		expect(protocolAccepted(withLabel("x".repeat(30)))).toBe(true);
		expect(protocolAccepted(withLabel("x".repeat(31)))).toBe(false);
		expect(protocolAccepted(withLabel(" "))).toBe(false);
	});

	it("P-22: a hidden target is marked hidden: true, and false is refused", () => {
		const hidden = (value: unknown) => protocolWith({ levels: [level], hidden: value });
		expect(protocolAccepted(hidden(true))).toBe(true);
		expect(protocolAccepted(hidden(false))).toBe(false);
		expect(protocolAccepted(protocolWith({ levels: [level] }))).toBe(true);
	});

	it("P-14: a protocol holds at most 20 sources, each with a name and an author of 1 to 100 characters", () => {
		const sources = (n: number) => Array.from({ length: n }, (_, i) => source(i));
		expect(protocolAccepted(protocol({ sources: sources(20) }))).toBe(true);
		expect(protocolAccepted(protocol({ sources: sources(21) }))).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), name: "x".repeat(100) }] }))).toBe(
			true
		);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), name: "x".repeat(101) }] }))).toBe(
			false
		);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), name: "" }] }))).toBe(false);
		expect(
			protocolAccepted(protocol({ sources: [{ ...source(), author: "x".repeat(101) }] }))
		).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), author: "" }] }))).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), id: "not-a-uuid" }] }))).toBe(
			false
		);
		expect(
			protocolAccepted(protocol({ sources: [{ ...source(), allowRepublish: undefined }] }))
		).toBe(false);
		expect(protocolAccepted(protocol({ sources: [{ ...source(), extra: 1 }] }))).toBe(false);
		expect(protocolAccepted({ ...protocol(), sources: undefined })).toBe(false);
	});

	it("P-14: a source that disallows republishing can be stored in a protocol", () => {
		expect(protocolAccepted(protocol({ sources: [source(1, false)] }))).toBe(true);
	});
});

describe("P-31 and P-32: published copies", () => {
	const published = (overrides: Record<string, unknown> = {}) => ({
		...protocol(),
		id: OTHER,
		author: "Ann",
		publishedAt: "2026-12-05T10:00:00.000Z",
		allowRepublish: true,
		...overrides,
	});
	const publicAccepted = (data: unknown) => PublicProtocol.safeParse(data).success;

	it("P-31: a published copy has no hidden targets", () => {
		expect(publicAccepted(published())).toBe(true);
		const hidden = [
			{ id: TARGET, name: "Arms", icon: "arms", levels: [level], metrics: [], hidden: true },
		];
		expect(publicAccepted(published({ targets: hidden }))).toBe(false);
	});

	it("P-32: a published copy carries allowRepublish and sources", () => {
		expect(publicAccepted(published({ allowRepublish: undefined }))).toBe(false);
		expect(publicAccepted(published({ sources: [source(1, false)] }))).toBe(true);
		expect(publicAccepted(published({ sources: undefined }))).toBe(false);
	});

	it("ADR 0032: a published copy's author is 1 to 100 characters", () => {
		expect(publicAccepted(published({ author: "x".repeat(100) }))).toBe(true);
		expect(publicAccepted(published({ author: "x".repeat(101) }))).toBe(false);
		expect(publicAccepted(published({ author: "" }))).toBe(false);
		expect(publicAccepted(published({ author: "A\u0000" }))).toBe(false);
	});
});

describe("ADR 0039: archived targets", () => {
	const target = {
		id: TARGET,
		name: "Arms",
		icon: "arms",
		levels: [],
		metrics: [{ id: "m-sets", label: "sets", type: "number", default: 3 }],
	};
	const archived = { target, protocolId: "standard", protocolName: "Standard" };
	const isValid = (data: unknown) => ArchivedTargetData.safeParse(data).success;

	it("holds the target as it was, hidden or not, and its protocol's id and name", () => {
		expect(isValid(archived)).toBe(true);
		expect(isValid({ ...archived, target: { ...target, hidden: true } })).toBe(true);
		expect(isValid({ ...archived, protocolName: "" })).toBe(false);
		expect(isValid({ target, protocolId: "standard" })).toBe(false);
		expect(isValid({ ...archived, target: { ...target, metrics: [] } })).toBe(false); // P-29
		expect(isValid({ ...archived, extra: 1 })).toBe(false);
	});

	it("is a change of its own type, live or deleted", () => {
		const change = {
			type: "archivedTarget",
			id: TARGET,
			hlc: "001796358870123:00000:0123456789abcdef",
		};
		expect(Change.safeParse({ ...change, deleted: false, data: archived }).success).toBe(true);
		expect(Change.safeParse({ ...change, deleted: true }).success).toBe(true);
	});
});
