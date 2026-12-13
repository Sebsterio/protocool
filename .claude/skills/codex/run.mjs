#!/usr/bin/env node
// The one way Claude calls Codex (the guard blocks direct `codex` calls). The task comes on stdin.
//
//   node .claude/skills/codex/run.mjs lookup [--model m] [--effort e] [--dir d] <<'EOF' …
//   node .claude/skills/codex/run.mjs edit --dir ../wo-x --allow src/ [--allow …] [--resume <thread>] <<'EOF' …
//
// Prints one JSON report. Exit 0: fine. 1: the run failed. 2: bad arguments, or changes that need a look.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The version whose sandbox behaviour was checked: writes, network, git commit and resume.
export const TESTED_VERSION = "0.177.4";
const here = dirname(fileURLToPath(import.meta.url));

export const MODES = {
	lookup: { sandbox: "read-only", model: "gpt-6-luna", effort: "low", minutes: 9 },
	edit: { sandbox: "workspace-write", model: "gpt-6.2-sol", effort: "medium", minutes: 30 },
};

// The user's config (MCP servers, plugins, browser and computer use) and allow rules (which run commands outside the
// sandbox) stay out of a delegated run.
const ISOLATION = [
	"--ignore-user-config",
	"--ignore-rules",
	...["plugins", "apps", "browser_use", "computer_use", "memories"].flatMap((f) => [
		"--disable",
		f,
	]),
];

export function parseArgs(argv) {
	const [mode, ...rest] = argv;
	if (!Object.hasOwn(MODES, mode)) throw new Error("the first argument is lookup or edit");
	const options = { mode, allow: [], ...MODES[mode] };
	for (let i = 0; i < rest.length; i += 2) {
		const [flag, value] = [rest[i], rest[i + 1]];
		if (value === undefined) throw new Error(`${flag} needs a value`);
		if (flag === "--allow") options.allow.push(value.replace(/\\/g, "/"));
		else if (["--model", "--effort", "--dir", "--resume", "--minutes"].includes(flag))
			options[flag.slice(2)] = value;
		else throw new Error(`unknown flag ${flag}`);
	}
	if (mode === "edit" && !options.dir) throw new Error("edit needs --dir ../wo-<name>");
	if (mode === "edit" && !options.allow.length)
		throw new Error("edit needs at least one --allow path");
	if (mode === "lookup" && options.resume) throw new Error("lookups aren't resumed");
	if (options.resume && !/^[0-9a-f-]{36}$/i.test(options.resume))
		throw new Error("--resume takes a thread id");
	return options;
}

export function codexArgs({ mode, sandbox, model, effort, resume }, schema) {
	const config = [
		'approval_policy="never"',
		'web_search="disabled"',
		'windows.sandbox="elevated"',
		`model_reasoning_effort="${effort}"`,
		// `exec resume` has no --sandbox flag.
		...(resume ? [`sandbox_mode="${sandbox}"`] : []),
	];
	const common = [
		...ISOLATION,
		...config.flatMap((c) => ["-c", c]),
		"-m",
		model,
		"--json",
		"--output-schema",
		schema,
	];
	if (resume) return ["exec", "resume", ...common, resume, "-"];
	return ["exec", ...common, "-s", sandbox, ...(mode === "lookup" ? ["--ephemeral"] : []), "-"];
}

// Codex's shell inherits this process's environment, so tokens are dropped. git refuses a folder owned by another
// user (the sandbox account), so the run's folder is marked safe for this run only.
export function cleanEnv(env, dir) {
	const secret = /token|secret|passw|credential|api_?key|mongo|^(claude|anthropic|gh_|github_)/i;
	const kept = Object.fromEntries(Object.entries(env).filter(([name]) => !secret.test(name)));
	kept.GIT_CONFIG_PARAMETERS = `'safe.directory=${dir.replace(/\\/g, "/")}'`;
	return kept;
}

const PROTECTED =
	/(^|\/)(\.claude|\.github|\.codex|\.agents)\/|(^|\/)(claude|agents|agents\.override)\.md$|^docs\/(spec|decisions)\/|(^|\/)(package(-lock)?\.json|\.env[^/]*|\.npmrc|[^/]*\.config\.[^/]+|tsconfig[^/]*\.json)$/i;

export function outOfScope(files, allow) {
	return files.filter(
		(file) =>
			PROTECTED.test(file) ||
			!allow.some((a) => file === a || file.startsWith(a.endsWith("/") ? a : `${a}/`))
	);
}

// ---- Running ----

const git = (dir, ...args) =>
	execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 2 ** 26 }).trimEnd();

// `-z` entries are "XY path"; a rename adds the old path as an entry of its own.
function statusFiles(dir, ...flags) {
	const entries = git(dir, "status", "--porcelain", "-z", ...flags)
		.split("\0")
		.filter(Boolean);
	return entries.map((e) => (e[2] === " " ? e.slice(3) : e));
}

function findCodex() {
	for (const folder of (process.env.PATH || "").split(delimiter)) {
		for (const root of [folder, join(folder, "..", "lib")]) {
			const entry = join(root, "node_modules", "@openai", "codex", "bin", "codex.js");
			if (existsSync(entry)) return entry;
		}
	}
	throw new Error("the Codex CLI isn't on PATH");
}

function checkWorktree(dir) {
	const [gitDir, commonDir] = git(
		dir,
		"rev-parse",
		"--path-format=absolute",
		"--git-dir",
		"--git-common-dir"
	).split("\n");
	if (gitDir === commonDir || !basename(dir).startsWith("wo-"))
		throw new Error("edit runs only in a ../wo-* worktree");
}

function killTree(child) {
	if (process.platform !== "win32") return child.kill("SIGKILL");
	try {
		execFileSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" });
	} catch {
		// Already gone.
	}
}

function exec(entry, args, { dir, env, input, minutes }) {
	return new Promise((done) => {
		const child = spawn(process.execPath, [entry, ...args], { cwd: dir, env });
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			killTree(child);
		}, minutes * 60_000);
		child.stdout.on("data", (c) => (stdout += c));
		child.stderr.on("data", (c) => (stderr += c));
		child.on("close", (code) => {
			clearTimeout(timer);
			done({ code, stdout, stderr, timedOut });
		});
		child.stdin.end(input);
	});
}

export function readEvents(jsonl) {
	const report = { thread: "", message: "", usage: null, errors: [] };
	for (const line of jsonl.split("\n")) {
		let event;
		try {
			event = JSON.parse(line);
		} catch {
			continue;
		}
		if (event.type === "thread.started") report.thread = event.thread_id;
		if (event.type === "item.completed" && event.item.type === "agent_message")
			report.message = event.item.text;
		if (event.type === "turn.completed") report.usage = event.usage;
		if (event.type === "turn.failed") report.errors.push(String(event.error?.message));
		if (event.type === "error") report.errors.push(String(event.message));
	}
	return report;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const dir = resolve(options.dir || process.cwd());
	const task = readFileSync(0, "utf8").trim();
	if (!task) throw new Error("no task on stdin");
	const entry = findCodex();
	const warnings = [];
	const version = execFileSync(process.execPath, [entry, "--version"], { encoding: "utf8" }).trim();
	if (!version.endsWith(TESTED_VERSION))
		warnings.push(`${version} is not the tested ${TESTED_VERSION}: re-check the sandbox`);

	let before;
	if (options.mode === "edit") {
		checkWorktree(dir);
		if (!options.resume && statusFiles(dir, "-uall").length)
			throw new Error("the worktree isn't clean");
		before = { head: git(dir, "rev-parse", "HEAD"), ignored: statusFiles(dir, "--ignored") };
	}

	const preamble = readFileSync(join(here, "worker.md"), "utf8");
	const allowed = options.allow.length ? `\nAllowed paths: ${options.allow.join(", ")}\n` : "";
	const started = Date.now();
	const run = await exec(entry, codexArgs(options, join(here, "schema.json")), {
		dir,
		env: cleanEnv(process.env, dir),
		input: `${preamble}${allowed}\n## Task\n${task}\n`,
		minutes: Number(options.minutes),
	});
	const events = readEvents(run.stdout);
	let result = events.message;
	try {
		result = JSON.parse(events.message);
	} catch {
		// Not the schema's shape; report it as it is.
	}

	const report = {
		result,
		thread: options.mode === "edit" ? events.thread : undefined,
		model: `${options.model} ${options.effort}`,
		seconds: Math.round((Date.now() - started) / 1000),
		usage: events.usage,
		warnings,
	};
	if (before) {
		report.changed = statusFiles(dir, "-uall");
		report.outOfScope = outOfScope(report.changed, options.allow);
		const fresh = statusFiles(dir, "--ignored").filter(
			(f) => !before.ignored.includes(f) && !report.changed.includes(f)
		);
		if (fresh.length) warnings.push(`new ignored files: ${fresh.slice(0, 10).join(", ")}`);
		if (git(dir, "rev-parse", "HEAD") !== before.head) warnings.push("HEAD moved: Codex committed");
	}

	const failed = run.timedOut || run.code !== 0 || !events.message;
	if (failed) {
		const log = join(tmpdir(), `codex-run-${started}.log`);
		writeFileSync(log, `${run.stdout}\n--- stderr ---\n${run.stderr}`);
		report.failed = run.timedOut ? "timed out" : events.errors[0] || `exit ${run.code}`;
		report.log = log;
	}
	console.log(JSON.stringify(report, null, 1).slice(0, 8000));
	process.exitCode = failed ? 1 : report.outOfScope?.length ? 2 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
	main().catch((error) => {
		console.error(`codex run: ${error.message}`);
		process.exitCode = 2;
	});
}
