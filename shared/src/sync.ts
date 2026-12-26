// The sync wire format (ADR 0020, addendum of 2026-12-04): one endpoint, POST /api/sync, that pushes the client's
// outbox and pulls everything after its cursor. Step 9 builds the server side and step 10 the client.
// Approved on #93 (2026-12-04). Steps 9 and 10 build on it.
import { Uuid, endpoint } from "./contract.ts";
import { z } from "./zod.ts";

// ------------------------------------------------------------------------------------------------------------------
// Hybrid logical clock stamp

/**
 * `<wall>:<counter>:<node>`, fixed width, so comparing two stamps as strings compares them in time order:
 * - wall: Unix time in ms, 15 digits, zero-padded (13 digits today; 15 lasts until the year 33658);
 * - counter: 5 digits, zero-padded; orders events within one ms, reset when the wall advances;
 * - node: 16 lowercase hex digits, a random id per device (created once, kept in IndexedDB), which breaks ties.
 *
 * Example: `001796358870123:00002:9f3c1a7be2d04c55`.
 */
export const Hlc = z.string().regex(/^\d{15}:\d{5}:[0-9a-f]{16}$/);
export type Hlc = z.infer<typeof Hlc>;

/** The server clamps a stamp's wall time to at most this far past its own clock (ADR 0020). */
export const HLC_MAX_DRIFT_MS = 60_000;

// ------------------------------------------------------------------------------------------------------------------
// Records (ADR 0021's data model; step 9 builds the Mongoose side)

/** Protocol ids: client UUIDs; the starter protocol's id is fixed. */
export const ProtocolId = z.union([Uuid, z.literal("standard")]);
/** Target ids: client UUIDs; the starter protocol's targets have fixed ids (`standard-arms`, …). */
export const TargetId = z.union([Uuid, z.string().regex(/^standard-[a-z]{1,20}$/)]);
/**
 * Level and metric ids are local to their target. A line's values are keyed by metric id, so an id can't be a name
 * every object inherits (`constructor`, `__proto__`, `toString`): reading a missing value would find the inherited one.
 */
// A fixed list, not `id in Object.prototype`, so the client and the server always agree on it
const INHERITED_NAMES: ReadonlySet<string> = new Set([
	"__proto__",
	"__defineGetter__",
	"__defineSetter__",
	"__lookupGetter__",
	"__lookupSetter__",
	"constructor",
	"hasOwnProperty",
	"isPrototypeOf",
	"propertyIsEnumerable",
	"toLocaleString",
	"toString",
	"valueOf",
]);
const LocalId = z
	.string()
	.regex(/^[A-Za-z0-9_-]{1,36}$/)
	.refine((id) => !INHERITED_NAMES.has(id), "Reserved id");
export const LevelId = LocalId;
export type LevelId = z.infer<typeof LevelId>;
export const MetricId = LocalId;
export type MetricId = z.infer<typeof MetricId>;

// ------------------------------------------------------------------------------------------------------------------
// The string rule (ADR 0032): a string is well formed (no lone surrogates) and holds no control characters
// (U+0000 to U+001F), except line feed and tab in descriptions and notes. JSON escapes each of those as 6 bytes, so a
// valid record could otherwise pass the body limit.

const LONE_SURROGATE = /\p{Surrogate}/u; // in unicode mode, a surrogate pair is one code point, so only a lone one matches

function hasControlCharacter(value: string, multiline: boolean): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code < 0x20 && !(multiline && (code === 0x0a || code === 0x09))) return true;
	}
	return false;
}

/** Whether a string follows the rule. `multiline` (descriptions and notes) allows line feed and tab. */
export function isCleanString(
	value: string,
	{ multiline = false }: { multiline?: boolean } = {}
): boolean {
	return !hasControlCharacter(value, multiline) && !LONE_SURROGATE.test(value);
}

const BIDI_CONTROL = /[\u202A-\u202E\u2066-\u2069]/u; // they turn the text around them
/** Space, format and unassigned characters, the blank Braille pattern and the null notehead. */
const UNSEEN =
	/[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Control}\p{Format}\p{Unassigned}\u2800\u{1D159}]/gu;

/**
 * Whether other people can read a name: it has something to see, and nothing that turns the text next to it around. Only
 * for what is published or new: records that exist already may break this rule, and they must go on syncing.
 */
export const isReadableName = (name: string): boolean =>
	!BIDI_CONTROL.test(name) && name.replace(UNSEEN, "") !== "";

/** The string rule as a Zod string schema, for the single-line strings (names, labels, the account's name). */
export const cleanString = () =>
	z.string().refine((value) => isCleanString(value), "Invalid characters");
/** The string rule for descriptions and notes (line feed and tab allowed). */
export const cleanText = () =>
	z.string().refine((value) => isCleanString(value, { multiline: true }), "Invalid characters");

const hasUniqueIds = (items: readonly { id: string }[]) =>
	new Set(items.map((item) => item.id)).size === items.length;

/** The caps the schemas enforce (docs/spec), exported so that the client's checks use the same numbers. */
export const DATA_LIMITS = {
	protocolName: 100,
	protocolDescription: 2000,
	targets: 30, // P-19, hidden ones included
	sources: 20, // P-14
	author: 100,
	targetName: 50, // P-25
	targetDescription: 1000,
	label: 30, // P-27, P-28
	levels: 6, // P-28
	metrics: 3, // P-27
	intensity: 10,
	recovery: 14, // days
	value: 999, // M-4, P-27
	largeValue: 99_999, // of a large number (M-4, P-27)
	lines: 20, // M-4
	notes: 1000, // M-3
} as const;

// ------------------------------------------------------------------------------------------------------------------
// The protocol

const Level = z.strictObject({
	id: LevelId,
	label: cleanString().trim().min(1).max(DATA_LIMITS.label),
	intensity: z.int().min(0).max(DATA_LIMITS.intensity),
	recovery: z.int().min(0).max(DATA_LIMITS.recovery), // days of recovery after this level
});

const metricBase = { id: MetricId, label: cleanString().trim().min(1).max(DATA_LIMITS.label) };
/** The default is required and matches the type (P-27). */
const Metric = z.discriminatedUnion("type", [
	z.strictObject({
		...metricBase,
		type: z.literal("number"),
		default: z.int().min(0).max(DATA_LIMITS.value),
	}),
	z.strictObject({
		...metricBase,
		type: z.literal("large-number"),
		default: z.int().min(0).max(DATA_LIMITS.largeValue),
	}),
	z.strictObject({ ...metricBase, type: z.literal("checkbox"), default: z.boolean() }),
]);

const targetFields = {
	id: TargetId,
	name: cleanString().trim().min(1).max(DATA_LIMITS.targetName),
	description: cleanText().max(DATA_LIMITS.targetDescription).optional(),
	/** An icon key from the client's icon set (e.g. "arms"), not a URL (today's stores a bundled asset URL). */
	icon: z.string().regex(/^[a-z0-9-]{1,30}$/),
	levels: z.array(Level).max(DATA_LIMITS.levels),
	metrics: z.array(Metric).max(DATA_LIMITS.metrics),
};
/** The rules that need the whole target: P-29, and unique level and metric ids (entries refer to them by id). */
type Checked = { levels: { id: string }[]; metrics: { id: string }[] };
const hasLevelOrMetric = (t: Checked) => t.levels.length > 0 || t.metrics.length > 0;
const hasUniqueLevels = (t: Checked) => hasUniqueIds(t.levels);
const hasUniqueMetrics = (t: Checked) => hasUniqueIds(t.metrics);

/** `hidden: true` marks a hidden target (P-22); absent means shown. */
const Target = z
	.strictObject({ ...targetFields, hidden: z.literal(true).optional() })
	.refine(hasLevelOrMetric, { message: "A target needs a level or a metric", path: ["levels"] })
	.refine(hasUniqueLevels, { message: "Level ids must be unique", path: ["levels"] })
	.refine(hasUniqueMetrics, { message: "Metric ids must be unique", path: ["metrics"] });
/** A target of a published copy: hidden targets aren't published (P-31), so it has no `hidden`. */
const PublicTarget = z
	.strictObject(targetFields)
	.refine(hasLevelOrMetric, { message: "A target needs a level or a metric", path: ["levels"] })
	.refine(hasUniqueLevels, { message: "Level ids must be unique", path: ["levels"] })
	.refine(hasUniqueMetrics, { message: "Metric ids must be unique", path: ["metrics"] });

/** A library copy a protocol was imported from (P-14). Sources are read-only. */
const Source = z.strictObject({
	id: Uuid,
	name: cleanString().min(1).max(DATA_LIMITS.protocolName),
	author: cleanString().min(1).max(DATA_LIMITS.author),
	/** The publisher's choice (P-32). */
	allowRepublish: z.boolean(),
});

const protocolFields = <T extends z.ZodType>(target: T) => ({
	name: cleanString().trim().min(1).max(DATA_LIMITS.protocolName),
	description: cleanText().max(DATA_LIMITS.protocolDescription),
	/** Hidden targets included (P-19). */
	targets: z.array(target).max(DATA_LIMITS.targets),
	sources: z.array(Source).max(DATA_LIMITS.sources),
});
const hasUniqueTargets = (p: { targets: { id: string }[] }) => hasUniqueIds(p.targets);
const uniqueTargets = { message: "Target ids must be unique", path: ["targets"] };

export const ProtocolData = z
	.strictObject(protocolFields(Target))
	.refine(hasUniqueTargets, uniqueTargets);
export type ProtocolData = z.infer<typeof ProtocolData>;

/** What publishing copies of a protocol: everything but its hidden targets (P-22, P-31). */
export const publishedPart = ({ name, description, targets, sources }: ProtocolData) => ({
	name,
	description,
	targets: targets
		.filter((target) => !target.hidden)
		.map(({ hidden: _hidden, ...target }) => target),
	sources,
});

/**
 * A published protocol takes at most this many characters as JSON (P-31). The starter takes about 4,500, and one of 20 targets
 * with 4 levels and descriptions of 400 characters about 25,000.
 */
export const MAX_PUBLISHED_CHARACTERS = 40_000;

export const isTooLargeToPublish = (protocol: ProtocolData): boolean =>
	JSON.stringify(publishedPart(protocol)).length > MAX_PUBLISHED_CHARACTERS;

/**
 * A target that left its protocol while its entries were kept (ADR 0039): the target as it was, hidden or not, and the
 * protocol it was in. The statistics need it to name the entries.
 */
export const ArchivedTargetData = z.strictObject({
	target: Target,
	protocolId: ProtocolId,
	/** The protocol's name when the target was archived. */
	protocolName: cleanString().trim().min(1).max(DATA_LIMITS.protocolName),
});
export type ArchivedTargetData = z.infer<typeof ArchivedTargetData>;

/**
 * A published copy of a protocol: its own id, the author's display name, the publication time and the publisher's
 * republish choice (P-32). No hidden targets.
 */
export const PublicProtocol = z
	.strictObject({
		...protocolFields(PublicTarget),
		id: Uuid,
		author: cleanString().min(1).max(DATA_LIMITS.author),
		publishedAt: z.iso.datetime(),
		/** The last update (P-36); absent when there was none. */
		updatedAt: z.iso.datetime().optional(),
		allowRepublish: z.boolean(),
	})
	.refine(hasUniqueTargets, uniqueTargets);
export type PublicProtocol = z.infer<typeof PublicProtocol>;

/** What the library's list shows of a published protocol (P-9). */
export const ProtocolSummary = z.strictObject({
	id: Uuid,
	name: PublicProtocol.shape.name,
	author: PublicProtocol.shape.author,
	publishedAt: PublicProtocol.shape.publishedAt,
	updatedAt: PublicProtocol.shape.updatedAt,
	targets: z.array(z.strictObject({ name: targetFields.name, icon: targetFields.icon })),
});
export type ProtocolSummary = z.infer<typeof ProtocolSummary>;

/** A protocol in the library, as its author sees it (P-36). */
export const OwnPublished = ProtocolSummary.extend({
	/** The author's protocol that it was made from. Unknown for copies from before v1's updates. */
	protocolId: ProtocolId.optional(),
	allowRepublish: z.boolean(),
});
export type OwnPublished = z.infer<typeof OwnPublished>;

// ------------------------------------------------------------------------------------------------------------------
// The entry (ADR 0032)

/** An entry's date: the user's local calendar date. */
export const LocalDate = z.iso.date(); // YYYY-MM-DD

/**
 * One log or plan: values by metric id (at most 3, whole numbers 0 to 99,999 or booleans). The line doesn't know its
 * metrics' types, so a value over 999 passes for every metric.
 */
const Line = z.strictObject({
	values: z
		.record(MetricId, z.union([z.int().min(0).max(DATA_LIMITS.largeValue), z.boolean()]))
		.refine(
			(values) => Object.keys(values).length <= DATA_LIMITS.metrics,
			`A line holds at most ${DATA_LIMITS.metrics} values`
		),
	/** true: a log; false: a plan (M-4). */
	done: z.boolean(),
});
export type Line = z.infer<typeof Line>;

/** The level as a snapshot (M-21): copied when set, so editing a protocol's level changes no entry. */
const EntryLevel = z.strictObject({
	/** The target's level it was set from; absent for a custom level. */
	levelId: LevelId.optional(),
	intensity: z.int().min(0).max(DATA_LIMITS.intensity),
	recovery: z.int().min(0).max(DATA_LIMITS.recovery),
	/** false: planned; true: done (M-11). */
	done: z.boolean(),
});
export type EntryLevel = z.infer<typeof EntryLevel>;

export const EntryData = z
	.strictObject({
		date: LocalDate,
		targetId: TargetId,
		details: z.array(Line).max(DATA_LIMITS.lines),
		/** null is "no level" (M-14); intensity 0 is a valid level. */
		level: EntryLevel.nullable(),
		/** 1 to 1000 characters, not only whitespace (M-3, M-22): the data layer drops notes of only whitespace. */
		notes: cleanText()
			.min(1)
			.max(DATA_LIMITS.notes)
			.refine((notes) => notes.trim().length > 0, "Notes can't be only whitespace")
			.optional(),
	})
	// M-22: a live entry isn't empty (notes, when present, are never only whitespace).
	.refine(
		(entry) => entry.details.length > 0 || entry.level !== null || entry.notes !== undefined,
		{
			message: "An entry can't be empty",
			path: ["details"],
		}
	);
export type EntryData = z.infer<typeof EntryData>;

/** One per user, fixed id `settings`: only the current protocol (ADR 0020). */
export const SettingsData = z.strictObject({ currentProtocolId: ProtocolId.nullable() });
export type SettingsData = z.infer<typeof SettingsData>;

/** An entry's id is its natural key, `<date>:<targetId>`, so two devices logging the same day and target merge. */
export const EntryId = z.string().regex(/^\d{4}-\d{2}-\d{2}:[A-Za-z0-9-]{1,36}$/);

// ------------------------------------------------------------------------------------------------------------------
// Changes

const stamp = { hlc: Hlc };
const live = <T extends string, I extends z.ZodType, D extends z.ZodType>(
	type: T,
	id: I,
	data: D
) => z.strictObject({ type: z.literal(type), id, ...stamp, deleted: z.literal(false), data });
const tombstone = <T extends string, I extends z.ZodType>(type: T, id: I) =>
	z.strictObject({ type: z.literal(type), id, ...stamp, deleted: z.literal(true) });

/**
 * One record's new state: the whole record (last write wins per record, by stamp), or a tombstone with no data.
 * The server checks that an entry's id matches its date and targetId, and an archived target's id its target's.
 */
export const Change = z.discriminatedUnion("type", [
	z.discriminatedUnion("deleted", [
		live("protocol", ProtocolId, ProtocolData),
		tombstone("protocol", ProtocolId),
	]),
	z.discriminatedUnion("deleted", [live("entry", EntryId, EntryData), tombstone("entry", EntryId)]),
	z.discriminatedUnion("deleted", [
		live("settings", z.literal("settings"), SettingsData),
		tombstone("settings", z.literal("settings")),
	]),
	z.discriminatedUnion("deleted", [
		live("archivedTarget", TargetId, ArchivedTargetData),
		tombstone("archivedTarget", TargetId),
	]),
]);
export type Change = z.infer<typeof Change>;

/** A pulled change also carries the server's revision for that user. */
export const PulledChange = z.intersection(Change, z.object({ rev: z.int().min(1) }));
export type PulledChange = z.infer<typeof PulledChange>;

/** Names a pushed change by its type, id and the stamp the client sent, so the client can clear it from its outbox. */
export const ChangeRef = z.strictObject({
	type: z.enum(["protocol", "entry", "settings", "archivedTarget"]),
	id: z.string(),
	hlc: Hlc,
});
export type ChangeRef = z.infer<typeof ChangeRef>;

// ------------------------------------------------------------------------------------------------------------------
// Cursor, paging and batching

/**
 * The cursor is the last revision the client has applied: the user's revision counter, an integer. 0 means "from the
 * start". The client keeps it as given and never computes with it.
 */
export const Cursor = z.int().min(0);

export const SYNC_LIMITS = {
	/**
	 * The JSON body limit for POST /api/sync only; the rest of the API keeps step 6's 100 kb. The largest valid
	 * protocol (ADR 0032) is about 76 kB in ASCII and about 167 kB in a 3-byte script. This keeps it pushable.
	 */
	serverBodyLimitBytes: 256_000,
	/** Push: at most this many changes per request… */
	pushMaxChanges: 100,
	/**
	 * …and the client stops adding changes before the serialized request passes this size (UTF-8 bytes). A single
	 * change bigger than this goes alone in its own request.
	 */
	pushMaxBytes: 90_000,
	/** Pull: at most this many changes per response, in revision order… */
	pullMaxChanges: 500,
	/** …and the server stops adding changes once the page passes this size (it always sends at least one). */
	pullMaxBytes: 1_000_000,
} as const;

export const SyncRequest = z.strictObject({
	cursor: Cursor,
	changes: z.array(Change).max(SYNC_LIMITS.pushMaxChanges),
});
export type SyncRequest = z.infer<typeof SyncRequest>;

export const SyncResponse = z.strictObject({
	/** Written: the stamp was newer than the stored one. */
	accepted: z.array(ChangeRef),
	/** Not written: a duplicate or an older stamp. The client clears these from its outbox too. */
	ignored: z.array(ChangeRef),
	/** Every change after the request's cursor, in revision order, the client's own just-pushed changes included. */
	changes: z.array(PulledChange),
	/**
	 * The revision of the last change in `changes`, or the request's cursor when there are none. A cursor beyond the
	 * user's counter (another account's, or from before a restore) starts again from 0, so this can be lower than the
	 * cursor sent.
	 */
	cursor: Cursor,
	/** More changes wait after `cursor`: the client asks again with `changes: []` until this is false. */
	more: z.boolean(),
	/**
	 * Names the server's data since it was last restored from a backup (#338). When it isn't the one the client knows, the
	 * cursor and what the client believes is stored are worth nothing: it sends everything again and pulls from 0. Optional
	 * only for the client: a server from before this field doesn't send it.
	 */
	epoch: Uuid.optional(),
});
export type SyncResponse = z.infer<typeof SyncResponse>;

export const sync = endpoint({
	method: "POST",
	path: "/api/sync",
	auth: "required",
	request: { body: SyncRequest },
	response: { status: 200, body: SyncResponse },
});
