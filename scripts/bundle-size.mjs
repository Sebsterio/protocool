// Reports the gzipped size of the JavaScript that the page loads at once, and the change from another build (CI's
// `install-build` job; ADR 0031). It only warns: a budget that fails the build is planned for M6b.
//
// Usage: npm run client-build && node scripts/bundle-size.mjs client/dist [<another build's folder>]
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const WARN_ABOVE = 5_000; // bytes of growth in one pull request

/** The scripts that index.html names, and the chunks it preloads; not those that a page loads later. */
function initialJs(dist) {
	const html = readFileSync(path.join(dist, "index.html"), "utf8");
	const tags = html.match(/<(script|link)\b[^>]*>/g) ?? [];
	const urls = tags
		.filter((tag) => tag.startsWith("<script") || /\brel="modulepreload"/.test(tag))
		.map((tag) => /\b(?:src|href)="\/([^"]+\.js)"/.exec(tag)?.[1])
		.filter(Boolean);
	if (!urls.some((url) => url.startsWith("assets/"))) throw new Error(`No app script in ${dist}`);
	return urls.reduce((sum, url) => sum + gzipSync(readFileSync(path.join(dist, url))).length, 0);
}

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

const [dist, baseDist] = process.argv.slice(2);
if (!dist) throw new Error("Usage: node scripts/bundle-size.mjs <build> [<base build>]");
const size = initialJs(dist);
let report = `Initial JS: ${kB(size)} gzipped`;
let growth = 0;
if (baseDist) {
	try {
		const base = initialJs(baseDist);
		growth = size - base;
		report += ` (${growth < 0 ? "-" : "+"}${kB(Math.abs(growth))}; the base has ${kB(base)})`;
	} catch (error) {
		report += ` (no comparison: ${error.message})`;
	}
}

console.log(report);
if (process.env.GITHUB_ACTIONS) {
	// Shown on the run's page, and with the pull request's changes
	console.log(`::${growth > WARN_ABOVE ? "warning" : "notice"} title=Bundle size::${report}`);
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}
