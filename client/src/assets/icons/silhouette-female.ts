// The female Silhouette icons as SVG text, by path. A module of its own, so that they load together, apart from the app's code
export default import.meta.glob<string>("./target/silhouette/female/*.svg", {
	query: "?raw",
	import: "default",
	eager: true,
});
