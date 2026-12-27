// The starter protocol (P-8, #391): written on the first start and after the local
// data is cleared. Every id is fixed, so the starter is the same record on every device and its entries stay
// attached (ADR 0021): the protocol id `standard`, target ids `standard-<name>`, level and metric ids `<name>-…`.
// No `done` metric: Done belongs to the line (P-8, P-27, ADR 0032).
import type { ProtocolData } from "@app/shared";

export const STARTER_PROTOCOL_ID = "standard";

type Target = ProtocolData["targets"][number];

type Metric = Target["metrics"][number];

const levels = (name: string, recoveries: [number, number, number]): Target["levels"] =>
	(["Light", "Medium", "Hard"] as const).map((label, i) => ({
		id: `${name}-level-${i + 1}`,
		label,
		intensity: i + 1,
		recovery: recoveries[i] ?? 0,
	}));

/** The defaults of the metrics by label. Steps go up to 99,999 (P-27). */
const metrics = (name: string, defaults: Record<string, number>): Metric[] =>
	Object.entries(defaults).map(([label, value]) => ({
		id: `${name}-${label}`,
		label,
		type: label === "steps" ? "large-number" : "number",
		default: value,
	}));

/** The icon's key is the name in lower case, and so is the part of the ids that tells the targets apart. */
const target = (
	name: string,
	description: string,
	defaults: Record<string, number>,
	recoveries: [number, number, number]
): Target => {
	const key = name.toLowerCase();
	return {
		id: `standard-${key}`,
		name,
		description,
		icon: key,
		levels: levels(key, recoveries),
		metrics: metrics(key, defaults),
	};
};

const strength = (name: string, description: string, kg: number) =>
	target(name, description, { sets: 3, reps: 10, kg }, [0, 1, 2]);
const gentle = (name: string, description: string, defaults: Record<string, number>) =>
	target(name, description, defaults, [0, 0, 0]);

export const starterProtocol: ProtocolData = {
	name: "Standard protocol",
	description: `How this app works, in 5 steps:

1. In the TRACKER, press a cell to select it, or long-press to edit it by default.
2. In a cell, add the details of your workouts - LOG them on "today" or past days, or PLAN on "today" or future days.
3. Set a LEVEL of intensity with recovery days, so the Tracker will mark those following days as a REST period.
4. Customize anything: the metrics used for logs and plans, the levels along with their rest time, etc.
5. You can have as many PROTOCOLS as you want, browse the PUBLIC library, and sign in to share yours with others.

About "Standard Protocol":

- This is a starter protocol, for the whole body, at home or in a gym.
- The TARGETS follow a day: "steps" first, then a morning and an evening workout, and "stretching" at the end.
- Although it's a sensible routine for most people, it is meant to be adapted to your individual needs.
- Once you're familiar with the app, go ahead and make it your own, or browse the library to get inspired!`,
	targets: [
		gentle("Walking", "All your steps of the day, or one walk.", { steps: 5000, mins: 45 }),
		gentle("Mobility", "Moving joints through their full range, also as a warm-up.", { mins: 15 }),
		gentle("Balance", "Standing on one leg, or on an unstable surface.", { mins: 15 }),
		target("Cardio", "Running, cycling, swimming or rowing.", { mins: 30, km: 3 }, [0, 0, 1]),
		strength("Chest", "Push-ups, bench presses and flyes.", 20),
		strength("Back", "Rows, pull-ups and pulldowns.", 20),
		strength("Shoulders", "Overhead presses, lateral raises and reverse flyes.", 20),
		strength("Biceps", "Curls and chin-ups.", 10),
		strength("Triceps", "Dips, pushdowns and overhead extensions.", 10),
		target("Core", "Crunches, leg raises and rotations.", { sets: 3, reps: 10 }, [0, 1, 2]),
		strength("Glutes", "Hip thrusts, glute bridges and lunges.", 20),
		strength("Quads", "Squats, leg presses and step-ups.", 20),
		strength("Hamstrings", "Romanian deadlifts and leg curls.", 20),
		strength("Calves", "Standing and seated calf raises.", 20),
		gentle("Stretching", "Holding stretches for tight areas, also to cool down.", { mins: 15 }),
	],
	sources: [],
};
