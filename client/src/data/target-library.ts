// The target library (P-39): the ready-made targets that Add target offers, by category and section, in the order they
// show. They ship with the app, so they work without a network. Adding one makes an ordinary target of the protocol, which
// keeps no link to this list. A target's key is also its icon's key (`target-icons.ts`).
import { newLocalId } from "./ids.ts";
import type { Target } from "./protocol-targets.ts";

type Metric = Target["metrics"][number];
type Level = Target["levels"][number];
/** Metrics and levels get their ids when the target is added. */
type Unsaved<T> = T extends unknown ? Omit<T, "id"> : never;

export interface LibraryTarget {
	key: string;
	name: string;
	description: string;
	metrics: Unsaved<Metric>[];
	levels: Unsaved<Level>[];
}
export interface LibrarySection {
	name: string;
	targets: LibraryTarget[];
}
export interface LibraryCategory {
	name: string;
	sections: LibrarySection[];
}

const number = (label: string, value: number): Unsaved<Metric> => ({
	label,
	type: "number",
	default: value,
});
const large = (label: string, value: number): Unsaved<Metric> => ({
	label,
	type: "large-number",
	default: value,
});
const level = (label: string, intensity: number, recovery: number): Unsaved<Level> => ({
	label,
	intensity,
	recovery,
});

const REPS = [number("sets", 1), number("reps", 10)];
const WEIGHTED = [...REPS, number("kg", 20)];
const HOLD = [number("sets", 1), number("secs", 30)];
const DISTANCE = [number("mins", 20), number("km", 2)];
const mins = (value: number) => [number("mins", value)];

const lightToHard = (medium: number, hard: number) => [
	level("Light", 1, 0),
	level("Medium", 2, medium),
	level("Hard", 3, hard),
];
const STRENGTH = lightToHard(1, 2);
const ACTIVITY = lightToHard(0, 1);
const GENTLE = lightToHard(0, 0);

const ready = (
	key: string,
	name: string,
	description: string,
	metrics: Unsaved<Metric>[],
	levels: Unsaved<Level>[]
): LibraryTarget => ({ key, name, description, metrics, levels });

export const TARGET_LIBRARY: LibraryCategory[] = [
	{
		name: "Body",
		sections: [
			{
				name: "Workout splits",
				targets: [
					ready(
						"full-body",
						"Full body",
						"A session for the whole body, such as squats, presses and rows.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"upper-body",
						"Upper body",
						"Chest, back, shoulders and arms in one session.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lower-body",
						"Lower body",
						"Glutes, quads, hamstrings and calves in one session.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"push",
						"Push",
						"Pressing work for the chest, shoulders and triceps.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"pull",
						"Pull",
						"Rows, pull-ups and curls for the back and biceps.",
						WEIGHTED,
						STRENGTH
					),
				],
			},
			{
				name: "Muscle groups",
				targets: [
					ready("chest", "Chest", "Bench presses, push-ups and flyes.", WEIGHTED, STRENGTH),
					ready("back", "Back", "Rows, pull-ups and pulldowns.", WEIGHTED, STRENGTH),
					ready(
						"shoulders",
						"Shoulders",
						"Overhead presses and raises for all three parts of the deltoid.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"arms",
						"Arms",
						"Curls, triceps extensions and close-grip presses.",
						WEIGHTED,
						STRENGTH
					),
					ready("forearms", "Forearms", "Wrist curls, carries and hangs.", WEIGHTED, STRENGTH),
					ready("neck", "Neck", "Neck curls, extensions and isometric holds.", WEIGHTED, STRENGTH),
					ready("core", "Core", "Planks, crunches and rotations.", WEIGHTED, STRENGTH),
					ready("glutes", "Glutes", "Hip thrusts, bridges and squats.", WEIGHTED, STRENGTH),
					ready("legs", "Legs", "Squats, lunges, deadlifts and calf raises.", WEIGHTED, STRENGTH),
					ready("quads", "Quads", "Squats, leg presses and leg extensions.", WEIGHTED, STRENGTH),
					ready(
						"hamstrings",
						"Hamstrings",
						"Romanian deadlifts and leg curls.",
						WEIGHTED,
						STRENGTH
					),
					ready("calves", "Calves", "Standing and seated calf raises.", WEIGHTED, STRENGTH),
				],
			},
			{
				name: "Muscles",
				targets: [
					ready(
						"front-delts",
						"Front delts",
						"Anterior deltoid. Overhead presses and front raises.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"side-delts",
						"Side delts",
						"Lateral deltoid. Lateral raises and upright rows.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"rear-delts",
						"Rear delts",
						"Posterior deltoid. Reverse flyes and face pulls.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"rotator-cuff",
						"Rotator cuff",
						"The small muscles that steady the shoulder. External and internal rotations with a band.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"upper-chest",
						"Upper chest",
						"The clavicular part of the pectoralis major. Incline presses and low-to-high flyes.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lower-chest",
						"Lower chest",
						"The lower fibres of the pectoralis major. Dips and decline presses.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"serratus-anterior",
						"Serratus anterior",
						"Holds the shoulder blade to the ribs. Push-ups plus and wall slides.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lats",
						"Lats",
						"Latissimus dorsi. Pull-ups, pulldowns and rows.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"upper-traps",
						"Upper traps",
						"Upper trapezius. Shrugs and carries.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lower-traps",
						"Lower traps",
						"Lower trapezius. Y-raises and scapular pull-ups.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"rhomboids",
						"Rhomboids",
						"Between the shoulder blades. Rows with a squeeze at the end.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lower-back",
						"Lower back",
						"Erector spinae. Back extensions and deadlifts.",
						WEIGHTED,
						STRENGTH
					),
					ready("biceps", "Biceps", "Curls and chin-ups.", WEIGHTED, STRENGTH),
					ready(
						"brachialis",
						"Brachialis",
						"Under the biceps. Hammer curls and reverse curls.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"triceps",
						"Triceps",
						"Pushdowns, overhead extensions and dips.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"wrist-flexors",
						"Wrist flexors",
						"The inside of the forearm. Wrist curls and gripping.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"wrist-extensors",
						"Wrist extensors",
						"The outside of the forearm. Reverse wrist curls.",
						WEIGHTED,
						STRENGTH
					),
					ready("abs", "Abs", "Rectus abdominis. Crunches and sit-ups.", WEIGHTED, STRENGTH),
					ready(
						"lower-abs",
						"Lower abs",
						"The lower part of the rectus abdominis. Leg raises and reverse crunches.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"obliques",
						"Obliques",
						"The sides of the waist. Side planks and rotations.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"deep-core",
						"Deep core",
						"Transversus abdominis. Dead bugs and bracing.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"side-glutes",
						"Side glutes",
						"Gluteus medius and minimus. Clamshells and side-lying leg raises.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"adductors",
						"Adductors",
						"The inner thigh. Copenhagen planks and adductor squeezes.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"hip-flexors",
						"Hip flexors",
						"Iliopsoas. Banded marches and leg raises.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"deep-hip-rotators",
						"Deep hip rotators",
						"Piriformis and its neighbours. Banded hip rotations.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"inner-quads",
						"Inner quads",
						"Vastus medialis. Step-downs and full-range leg extensions.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"gastrocnemius",
						"Gastrocnemius",
						"The upper calf. Straight-leg calf raises.",
						WEIGHTED,
						STRENGTH
					),
					ready("soleus", "Soleus", "The lower calf. Bent-knee calf raises.", WEIGHTED, STRENGTH),
					ready("shins", "Shins", "Tibialis anterior. Toe raises.", WEIGHTED, STRENGTH),
					ready(
						"foot-muscles",
						"Foot muscles",
						"The arch of the foot. Towel curls and short-foot holds.",
						WEIGHTED,
						STRENGTH
					),
				],
			},
		],
	},
	{
		name: "Strength",
		sections: [
			{
				name: "Lifting",
				targets: [
					ready(
						"squat",
						"Squat",
						"A barbell on the back, or a goblet or front squat.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"deadlift",
						"Deadlift",
						"Lifting a barbell from the floor to standing.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"romanian-deadlift",
						"Romanian deadlift",
						"A hip hinge with nearly straight legs.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"bench-press",
						"Bench press",
						"Pressing a barbell or dumbbells lying on a bench.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"overhead-press",
						"Overhead press",
						"Pressing a weight from the shoulders to overhead.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"bent-over-row",
						"Bent-over row",
						"Pulling a weight to the waist with the back flat.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"hip-thrust",
						"Hip thrust",
						"Driving the hips up with the upper back on a bench.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"biceps-curl",
						"Biceps curl",
						"Curling a weight with the elbows still.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"lateral-raise",
						"Lateral raise",
						"Raising light weights out to the sides.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"kettlebell-swing",
						"Kettlebell swing",
						"Swinging a kettlebell to chest height from the hips.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"farmers-carry",
						"Farmer's carry",
						"Walking with a heavy weight in each hand.",
						[number("sets", 1), number("metres", 20), number("kg", 20)],
						STRENGTH
					),
				],
			},
			{
				name: "Machines and cables",
				targets: [
					ready(
						"leg-press",
						"Leg press",
						"Pressing a platform away with the legs.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"leg-extension",
						"Leg extension",
						"Straightening the knees against a pad.",
						WEIGHTED,
						STRENGTH
					),
					ready("leg-curl", "Leg curl", "Bending the knees against a pad.", WEIGHTED, STRENGTH),
					ready(
						"lat-pulldown",
						"Lat pulldown",
						"Pulling a bar down to the chest.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"cable-row",
						"Cable row",
						"Pulling a cable to the waist, seated.",
						WEIGHTED,
						STRENGTH
					),
					ready(
						"chest-fly",
						"Chest fly",
						"Bringing the arms together against a machine or cables.",
						WEIGHTED,
						STRENGTH
					),
				],
			},
			{
				name: "Bodyweight and calisthenics",
				targets: [
					ready(
						"push-up",
						"Push-up",
						"On the floor, on the knees or with the hands raised.",
						REPS,
						STRENGTH
					),
					ready("lunge", "Lunge", "Forward, reverse or walking.", REPS, STRENGTH),
					ready(
						"glute-bridge",
						"Glute bridge",
						"Lifting the hips from the floor, on one or both legs.",
						REPS,
						STRENGTH
					),
					ready("sit-up", "Sit-up", "Curling up from the floor.", REPS, STRENGTH),
					ready("burpee", "Burpee", "A squat, a push-up and a jump in one move.", REPS, STRENGTH),
					ready(
						"pull-up",
						"Pull-up",
						"Pulling the chin over a bar, with either grip.",
						[number("sets", 1), number("reps", 10), number("added kg", 0)],
						STRENGTH
					),
					ready(
						"dip",
						"Dip",
						"Lowering and pressing up between two bars.",
						[number("sets", 1), number("reps", 10), number("added kg", 0)],
						STRENGTH
					),
					ready(
						"inverted-row",
						"Inverted row",
						"Pulling the chest to a low bar with the heels on the floor.",
						REPS,
						STRENGTH
					),
				],
			},
			{
				name: "Isometric",
				targets: [
					ready("plank", "Plank", "A straight body held on the forearms.", HOLD, STRENGTH),
					ready("side-plank", "Side plank", "A straight body held on one arm.", HOLD, STRENGTH),
					ready("wall-sit", "Wall sit", "Sitting against a wall without a chair.", HOLD, STRENGTH),
					ready(
						"l-sit",
						"L-sit",
						"Holding the legs straight out in front, on the hands.",
						HOLD,
						STRENGTH
					),
					ready("handstand", "Handstand", "Against a wall or free.", HOLD, STRENGTH),
					ready(
						"planche",
						"Planche",
						"A horizontal body held on straight arms, or a tuck version.",
						HOLD,
						STRENGTH
					),
				],
			},
			{
				name: "Hanging",
				targets: [
					ready("dead-hang", "Dead hang", "Hanging relaxed from a bar.", HOLD, STRENGTH),
					ready(
						"active-hang",
						"Active hang",
						"Hanging with the shoulders pulled down.",
						HOLD,
						STRENGTH
					),
					ready(
						"hollow-hang",
						"Hollow hang",
						"An active hang with the body curved like a C and the elbows slightly bent.",
						HOLD,
						STRENGTH
					),
					ready(
						"flexed-arm-hang",
						"Flexed-arm hang",
						"Holding the chin over the bar.",
						HOLD,
						STRENGTH
					),
					ready(
						"hanging-leg-raise",
						"Hanging leg raise",
						"Raising the legs while hanging from a bar.",
						REPS,
						STRENGTH
					),
					ready("monkey-bars", "Monkey bars", "Swinging from bar to bar.", HOLD, STRENGTH),
				],
			},
		],
	},
	{
		name: "Cardio",
		sections: [
			{
				name: "Activities",
				targets: [
					ready(
						"cardio",
						"Cardio",
						"Running, cycling, rowing or brisk walking.",
						DISTANCE,
						ACTIVITY
					),
					ready("walking", "Walking", "Outside or on a treadmill.", DISTANCE, ACTIVITY),
					ready("hiking", "Hiking", "Longer walks on trails and hills.", DISTANCE, ACTIVITY),
					ready("cycling", "Cycling", "Outside or on a stationary bike.", DISTANCE, ACTIVITY),
					ready(
						"swimming",
						"Swimming",
						"Any stroke, in a pool or open water.",
						[number("mins", 20), large("metres", 500)],
						ACTIVITY
					),
					ready("rowing", "Rowing", "On the water or on a rowing machine.", DISTANCE, ACTIVITY),
					ready("jump-rope", "Jump rope", "Steady skipping or intervals.", mins(30), ACTIVITY),
				],
			},
			{
				name: "Running and conditioning",
				targets: [
					ready(
						"jogging",
						"Jogging",
						"An easy run at a pace that allows talking.",
						DISTANCE,
						ACTIVITY
					),
					ready("long-run", "Long run", "The longest easy run of the week.", DISTANCE, ACTIVITY),
					ready(
						"sprinting",
						"Sprinting",
						"Short runs at full effort with full rests.",
						[number("sets", 1), number("metres", 100)],
						STRENGTH
					),
					ready(
						"hiit",
						"HIIT",
						"High-intensity intervals with short rests.",
						[number("rounds", 8), number("work secs", 30), number("rest secs", 15)],
						STRENGTH
					),
				],
			},
		],
	},
	{
		name: "Sports",
		sections: [
			{
				name: "Sports",
				targets: [
					ready("football", "Football", "A match, a kick-about or training.", mins(30), ACTIVITY),
					ready("basketball", "Basketball", "A game, shooting or drills.", mins(30), ACTIVITY),
					ready("tennis", "Tennis", "Singles, doubles or practice.", mins(30), ACTIVITY),
					ready("padel", "Padel", "A match or practice.", mins(30), ACTIVITY),
					ready(
						"climbing",
						"Climbing",
						"Bouldering, sport or indoor climbing.",
						mins(30),
						ACTIVITY
					),
					ready(
						"boxing-and-martial-arts",
						"Boxing and martial arts",
						"Sparring, bag work or a class.",
						mins(30),
						ACTIVITY
					),
					ready("dancing", "Dancing", "A class, practice or a night out.", mins(30), ACTIVITY),
					ready("surfing", "Surfing", "Time in the water.", mins(30), ACTIVITY),
				],
			},
			{
				name: "Athletic skills",
				targets: [
					ready("plyometrics", "Plyometrics", "Box jumps, bounds and hops.", REPS, STRENGTH),
					ready(
						"grip-strength",
						"Grip strength",
						"Grippers, plate pinches and thick-bar holds.",
						REPS,
						ACTIVITY
					),
				],
			},
		],
	},
	{
		name: "Mobility and care",
		sections: [
			{
				name: "Mobility and mind-body",
				targets: [
					ready("stretching", "Stretching", "Holding stretches for tight areas.", mins(15), GENTLE),
					ready(
						"mobility",
						"Mobility",
						"Moving joints through their full range.",
						mins(15),
						GENTLE
					),
					ready("yoga", "Yoga", "Any style, at home or in a class.", mins(15), GENTLE),
					ready("pilates", "Pilates", "On a mat or a reformer.", mins(15), GENTLE),
					ready(
						"balance",
						"Balance",
						"Standing on one leg, or on an unstable surface.",
						mins(15),
						GENTLE
					),
					ready(
						"animal-movement",
						"Animal movement",
						"Crawls and flows, such as animal flow and primal flow.",
						mins(15),
						GENTLE
					),
				],
			},
			{
				name: "Joint care",
				targets: [
					ready(
						"shoulder-stability",
						"Shoulder stability",
						"Band rotations, scapular push-ups and wall slides.",
						REPS,
						ACTIVITY
					),
					ready("posture", "Posture", "Chin tucks, thoracic extensions and rows.", REPS, ACTIVITY),
					ready(
						"hip-mobility",
						"Hip mobility",
						"Hip circles, 90/90 switches and deep squats.",
						REPS,
						ACTIVITY
					),
					ready(
						"knee-strength",
						"Knee strength",
						"Step-downs, split squats and wall sits.",
						REPS,
						ACTIVITY
					),
					ready(
						"ankle-stability",
						"Ankle stability",
						"Single-leg stands and calf raises.",
						REPS,
						ACTIVITY
					),
				],
			},
		],
	},
	{
		name: "Rest and recovery",
		sections: [
			{
				name: "Rest and recovery",
				targets: [
					ready(
						"rest-day",
						"Rest day",
						"A planned day without training.",
						[],
						[level("Full rest", 0, 0), level("Active rest", 1, 0)]
					),
					ready("sleep", "Sleep", "Hours slept.", [number("hours", 8)], []),
					ready("sauna", "Sauna", "Time in the heat.", mins(15), []),
					ready("cold-plunge", "Cold plunge", "A cold bath or shower.", mins(3), []),
					ready("massage", "Massage", "By a therapist, a partner or a massage gun.", mins(15), []),
				],
			},
		],
	},
];

/** A new target of a protocol, filled in from the library. */
export const targetFromLibrary = ({
	key,
	name,
	description,
	metrics,
	levels,
}: LibraryTarget): Target => ({
	id: crypto.randomUUID(),
	name,
	description,
	icon: key,
	levels: levels.map((item) => ({ id: newLocalId(), ...item })),
	metrics: metrics.map((item) => ({ id: newLocalId(), ...item })),
});

const words = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/** The word, and without a plural's ending: "squats" finds Squat, and "presses" Bench press. */
const formsOf = (word: string) => [
	word,
	...(/..s$/.test(word) ? [word.slice(0, -1)] : []),
	...(/...es$/.test(word) ? [word.slice(0, -2)] : []),
];

/** The library's targets that the test accepts; sections and categories left without one are dropped. */
const filterLibrary = (
	library: LibraryCategory[],
	accepts: (target: LibraryTarget, section: LibrarySection) => boolean
): LibraryCategory[] =>
	library
		.map(({ name, sections }) => ({
			name,
			sections: sections
				.map((section) => ({
					...section,
					targets: section.targets.filter((target) => accepts(target, section)),
				}))
				.filter(({ targets }) => targets.length > 0),
		}))
		.filter(({ sections }) => sections.length > 0);

/**
 * What a search finds in one category or, with null, in all of them. Every word typed must begin a word of the target's
 * name or section; "pushup" finds Push-up too. Descriptions count only when that finds nothing: many of them name other
 * targets, so "squat" would list Glutes and Quads before Squat.
 */
export function searchLibrary(search: string, category: string | null): LibraryCategory[] {
	const wanted = words(search).map(formsOf);
	const library = TARGET_LIBRARY.filter(({ name }) => category === null || name === category);
	const find = (textOf: (target: LibraryTarget) => string) =>
		filterLibrary(library, (target, section) => {
			const known = [...words(`${textOf(target)} ${section.name}`), words(target.name).join("")];
			return wanted.every((forms) =>
				known.some((other) => forms.some((form) => other.startsWith(form)))
			);
		});
	const byName = find(({ name }) => name);
	return byName.length ? byName : find(({ name, description }) => `${name} ${description}`);
}
