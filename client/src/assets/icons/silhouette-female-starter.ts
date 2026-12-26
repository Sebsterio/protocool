// The female Silhouette icons of the starter protocol's targets (`STARTER_KEYS`), as SVG text by path: all that the start needs
export default import.meta.glob<string>(
	"./target/silhouette/female/{balance,back,biceps,calves,cardio,chest,core,glutes,hamstrings,mobility,quads,shoulders,stretching,triceps,walking}.svg",
	{ query: "?raw", import: "default", eager: true }
);
