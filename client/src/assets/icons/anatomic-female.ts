// The other female Anatomic icons as SVG text, by path. A module of its own, so that they load together, once one is needed
export default import.meta.glob<string>(
	[
		"./target/anatomic/female/*.svg",
		"!./target/anatomic/female/{arms,back,calves,cardio,chest,core,glutes,quads}.svg",
	],
	{ query: "?raw", import: "default", eager: true }
);
