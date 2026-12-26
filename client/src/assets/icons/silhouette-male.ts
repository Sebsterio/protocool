// The other male Silhouette icons as SVG text, by path. A module of its own, so that they load together, once one is needed
export default import.meta.glob<string>(
	[
		"./target/silhouette/male/*.svg",
		"!./target/silhouette/male/{balance,back,biceps,calves,cardio,chest,core,glutes,hamstrings,mobility,quads,shoulders,stretching,triceps,walking}.svg",
	],
	{ query: "?raw", import: "default", eager: true }
);
