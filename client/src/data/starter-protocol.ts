// The starter protocol (converted from the 2020 `standardProgram.js`): written on the first start and after the local
// data is cleared. Every id is fixed, so the starter is the same record on every device and its entries stay
// attached (ADR 0021): the protocol id `standard`, target ids `standard-<name>`, level and metric ids `<name>-…`.
// No `done` metric: Done belongs to the line (P-8, P-27, ADR 0032).
import type { ProtocolData } from "@app/shared";

export const STARTER_PROTOCOL_ID = "standard";

type Target = ProtocolData["targets"][number];

const levels = (name: string, recoveries: [number, number, number]): Target["levels"] =>
	(["Light", "Medium", "Hard"] as const).map((label, i) => ({
		id: `${name}-level-${i + 1}`,
		label,
		intensity: i + 1,
		recovery: recoveries[i] ?? 0,
	}));

const strengthTarget = (name: string, description: string): Target => ({
	id: `standard-${name}`,
	name,
	description,
	icon: name,
	levels: levels(name, [0, 1, 2]),
	metrics: [
		{ id: `${name}-sets`, label: "sets", type: "number", default: 1 },
		{ id: `${name}-reps`, label: "reps", type: "number", default: 10 },
		{ id: `${name}-kg`, label: "kg", type: "number", default: 20 },
	],
});

export const starterProtocol: ProtocolData = {
	name: "Standard protocol",
	description:
		"A simple start for the whole body. Each time you train a target, choose how hard it was: Light, Medium or Hard. " +
		"The Tracker then shows how long that target may need to recover. Change the targets, levels and metrics to fit " +
		"your own training.",
	targets: [
		{
			id: "standard-cardio",
			name: "cardio",
			description: "Running, cycling, rowing or brisk walking.",
			icon: "cardio",
			levels: levels("cardio", [0, 0, 1]),
			metrics: [
				{ id: "cardio-mins", label: "mins", type: "number", default: 20 },
				{ id: "cardio-km", label: "km", type: "number", default: 2 },
			],
		},
		strengthTarget("arms", "Biceps curls, triceps extensions, dips."),
		strengthTarget("chest", "Push-ups, bench press, chest flyes."),
		strengthTarget("core", "Planks, crunches, leg raises."),
		strengthTarget("back", "Rows, pull-ups, lat pulldowns."),
		strengthTarget("glutes", "Hip thrusts, glute bridges, lunges."),
		strengthTarget("quads", "Squats, leg press, step-ups."),
		strengthTarget("calves", "Standing and seated calf raises."),
	],
	sources: [],
};
