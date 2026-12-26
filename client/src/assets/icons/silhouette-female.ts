// The other female Silhouette icons as SVG text, by path. A module of its own, so that they load together, once one is needed
export default import.meta.glob<string>(
	[
		"./target/silhouette/female/*.svg",
		"!./target/silhouette/female/{arms,back,calves,cardio,chest,core,glutes,quads}.svg",
	],
	{ query: "?raw", import: "default", eager: true }
);
