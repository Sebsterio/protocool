// Reports the gzipped size of the JavaScript that the page loads at once, and the change from another build (CI's
// `install-build` job; ADR 0031). It fails above the budget, and warns when one pull request adds much.
//
// Usage: npm run client-build && node scripts/bundle-size.mjs client/dist [<another build's folder>]
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

// About 4% above the 208.8 kB of 2026-12-25, and 1 kB more since #438. Before you raise it, check whether the new code can
// load later, with the page that needs it; say in the pull request why it can't.
const BUDGET = 218_000;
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
const over = size > BUDGET;
let report = `Initial JS: ${kB(size)} gzipped, ${over ? "over" : "within"} the budget of ${kB(BUDGET)}`;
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
	const level = over ? "error" : growth > WARN_ABOVE ? "warning" : "notice";
	console.log(`::${level} title=Bundle size::${report}`);
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
}
if (over) process.exitCode = 1;
