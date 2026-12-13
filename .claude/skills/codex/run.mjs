#!/usr/bin/env node
// The one way Claude calls Codex (the guard blocks direct `codex` calls). The task comes on stdin.
//
//   node .claude/skills/codex/run.mjs lookup [--model m] [--effort e] [--dir d] <<'EOF' …
//   node .claude/skills/codex/run.mjs edit --dir ../wo-x --allow src/ [--allow …] [--resume <thread>] <<'EOF' …
//
// While it runs, what Codex is doing is kept in a status file in ~/.claude/codex-runs, for a UI to show. It is rewritten
// every 5 seconds, so one that says `running` but is older than 30 seconds belongs to a run that was killed.
// Prints one JSON report. Exit 0: fine. 1: the run failed. 2: bad arguments, or changes that need a look.
import { execFileSync, spawn } from "node:child_process";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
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
		if (flag === "--untested-version") {
			options.untested = true;
			i--;
			continue;
		}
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
		// The defaults, pinned so no other config layer can widen a run.
		"sandbox_workspace_write.network_access=false",
		"sandbox_workspace_write.writable_roots=[]",
		"mcp_servers={}",
		"notify=[]",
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

// Codex's shell inherits this process's environment, and what it prints goes to OpenAI, so only what Windows, Node and
// git need is passed on. git refuses a folder owned by another user (the sandbox account), so the run's folder is
// marked safe for this run only.
const KEPT_ENV =
	/^(path|pathext|systemroot|systemdrive|windir|comspec|temp|tmp|userprofile|username|homedrive|homepath|home|appdata|localappdata|allusersprofile|programdata|programfiles(\(x86\))?|programw6432|commonprogramfiles(\(x86\))?|commonprogramw6432|number_of_processors|processor_[a-z0-9_]+|os|codex_home)$/i;

export function cleanEnv(env, dir) {
	const kept = Object.fromEntries(Object.entries(env).filter(([name]) => KEPT_ENV.test(name)));
	kept.GIT_CONFIG_PARAMETERS = `'safe.directory=${dir.replace(/\\/g, "/")}'`;
	return kept;
}

// Instructions, the spec, secrets and anything that configures a tool or CI: never in an edit run's scope.
const PROTECTED = [
	/(^|\/)(\.claude|\.github|\.codex|\.agents|\.vscode)\//,
	/(^|\/)(claude|agents|agents\.override)\.md$/,
	/^docs\/(spec|decisions)\//,
	/^scripts\/vitest\.mjs$/,
	/(^|\/)(package(-lock)?\.json|tsconfig[^/]*\.json|[^/]*\.config\.[^/]+)$/,
	/(^|\/)\.(env[^/]*|npmrc|nvmrc|mcp\.json|gitattributes|editorconfig|[a-z]+ignore|gitleaks\.toml|[a-z]+rc(\.[a-z]+)?)$/,
];

export function outOfScope(files, allow) {
	return files.filter(
		(file) =>
			// A folder here is a nested repository, whose files git doesn't list.
			file.endsWith("/") ||
			PROTECTED.some((re) => re.test(file.toLowerCase())) ||
			!allow.some((a) => file === a || file.startsWith(a.endsWith("/") ? a : `${a}/`))
	);
}

// Ignored files show in no diff, and a file can ignore itself, yet the test runner would still run it. Only the lint
// and compiler caches that a normal run writes are expected.
const CACHES = /(^|\/)(\.eslintcache|\.stylelintcache|[^/]*\.tsbuildinfo)$/;
export const hiddenFiles = (before, after) =>
	after.filter((file) => !before.includes(file) && !CACHES.test(file));

export const isTested = (version) => version.split(/\s+/).at(-1) === TESTED_VERSION;

// The wrapper's own findings come first and only Codex's answer is shortened, so it can't push them out of view.
export function formatReport({ result, ...findings }, limit = 6000) {
	const answer = typeof result === "string" ? result : JSON.stringify(result, null, 1);
	const cut = answer.length > limit ? `${answer.slice(0, limit)}\n… (answer cut)` : answer;
	return `${JSON.stringify(findings, null, 1)}\n--- Codex's answer ---\n${cut}`;
}

// ---- Status ----

// Outside what a run can write. One file per run, kept for a day after it ends.
const RUNS = join(homedir(), ".claude", "codex-runs");

// One line of plain text, without control or invisible characters: the task and Codex's commands are shown in a terminal.
export const oneLine = (text, limit = 80) => {
	const line = Array.from(
		String(text)
			.slice(0, 1000)
			.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
			.trim()
	);
	return line.length > limit ? `${line.slice(0, limit - 1).join("")}…` : line.join("");
};

export const titleOf = (task) => oneLine(task.split("\n")[0].replace(/^#+\s*/, ""));

// What an event of `codex exec --json` says Codex is doing, or undefined if it says nothing new.
export function activityOf({ type, item }) {
	if (type === "turn.started") return "thinking";
	if (!item || (type !== "item.started" && type !== "item.completed")) return undefined;
	if (item.type === "command_execution") {
		if (type === "item.completed") return "thinking";
		// Without the shell that launches it.
		const command = String(item.command)
			.slice(0, 1000)
			.replace(/^.*?\b(powershell|pwsh|cmd|bash)(\.exe)?"?\s+.*?(-Command|-lc|\/c)\s+/i, "")
			.replace(/^(["'])(.*)\1$/s, "$2");
		return oneLine(`running ${command}`);
	}
	if (item.type === "file_change")
		return oneLine(
			`editing ${[item.changes]
				.flat()
				.flatMap((c) => (typeof c?.path === "string" ? [basename(c.path)] : []))
				.join(", ")}`
		);
	if (item.type === "reasoning") return "thinking";
	return undefined;
}

// Old status files go; anything else in the folder is left alone.
function prune(folder) {
	for (const name of readdirSync(folder).filter((n) => /^\d+-\d+\.json$/.test(n))) {
		try {
			const file = join(folder, name);
			const info = lstatSync(file);
			if (info.isFile() && Date.now() - info.mtimeMs > 24 * 60 * 60_000) rmSync(file);
		} catch {
			// Gone already, or in use.
		}
	}
}

// The status only feeds a display, so nothing here may fail or delay a run.
export function trackRun(fields, folder = RUNS) {
	const file = join(folder, `${fields.startedAt}-${process.pid}.json`);
	const status = { ...fields, state: "running", activity: "starting" };
	const save = () => {
		try {
			writeFileSync(file, JSON.stringify({ ...status, updatedAt: Date.now() }));
		} catch {
			// Only the display misses it.
		}
	};
	try {
		mkdirSync(folder, { recursive: true });
		prune(folder);
	} catch {
		// As above.
	}
	save();
	// A command can be silent for minutes; the heartbeat tells a live run from a killed one. It mustn't keep the process
	// alive: after an error, nothing else would end it.
	const beat = setInterval(save, 5000).unref();
	const end = (state) => {
		if (status.state !== "running") return;
		clearInterval(beat);
		process.removeListener("exit", onExit);
		Object.assign(status, { state, activity: "" });
		save();
	};
	// An early exit, so the run isn't left showing as running. Exit code 2 means it needs a look.
	const onExit = (code) => end(code === 2 ? "check" : "failed");
	process.on("exit", onExit);
	return {
		event(event) {
			try {
				const activity = activityOf(event);
				if (!activity) return;
				status.activity = activity;
				save();
			} catch {
				// An event of an unexpected shape.
			}
		},
		end,
	};
}

// Calls back with each whole line of a stream that arrives in chunks.
export function lineReader(onLine) {
	// Kept in parts, so a long line isn't copied and split again for every chunk of it.
	let parts = [];
	return (chunk) => {
		if (!chunk.includes("\n")) return void parts.push(chunk);
		const lines = (parts.join("") + chunk).split("\n");
		parts = [lines.pop()];
		lines.forEach(onLine);
	};
}

const parseEvent = (line) => {
	try {
		return JSON.parse(line);
	} catch {
		return undefined;
	}
};

// ---- Running ----

// These run outside the sandbox, on a folder Codex has written to.
const git = (dir, ...args) =>
	execFileSync("git", ["-c", "core.fsmonitor=false", "-C", dir, ...args], {
		encoding: "utf8",
		maxBuffer: 2 ** 26,
	}).trimEnd();

// `-z` entries are "XY path"; a rename adds the old path as an entry of its own.
const statusEntries = (dir, ...flags) =>
	git(dir, "status", "--porcelain", "-z", ...flags)
		.split("\0")
		.filter(Boolean);
const entryPath = (e) => (e[2] === " " ? e.slice(3) : e);
const statusFiles = (dir, ...flags) => statusEntries(dir, ...flags).map(entryPath);
// `--ignored` lists new and changed files too, so only the ignored entries are kept.
export const ignoredFiles = (dir) =>
	statusEntries(dir, "--ignored")
		.filter((e) => e.startsWith("!! "))
		.map(entryPath);

function findCodex() {
	for (const folder of (process.env.PATH || "").split(delimiter).filter((f) => isAbsolute(f))) {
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

function exec(entry, args, { dir, env, input, minutes, onEvent }) {
	return new Promise((done) => {
		const child = spawn(process.execPath, [entry, ...args], { cwd: dir, env });
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			killTree(child);
		}, minutes * 60_000);
		const readLines = lineReader((line) => {
			const event = parseEvent(line);
			if (event) onEvent(event);
		});
		// A character split between two chunks stays whole.
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (c) => {
			stdout += c;
			readLines(c);
		});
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
		const event = parseEvent(line);
		if (!event) continue;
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
	// Project config could add tools to a run, so none may be there.
	if (existsSync(join(dir, ".codex"))) throw new Error(`remove ${join(dir, ".codex")} first`);
	const entry = findCodex();
	const warnings = [];
	const version = execFileSync(process.execPath, [entry, "--version"], { encoding: "utf8" }).trim();
	if (!isTested(version)) {
		const note = `${version} is not the tested ${TESTED_VERSION}: re-check the sandbox`;
		if (options.mode === "edit" && !options.untested)
			throw new Error(`${note} (the codex skill says how)`);
		warnings.push(note);
	}

	let before;
	if (options.mode === "edit") {
		checkWorktree(dir);
		if (!options.resume && statusFiles(dir, "-uall").length)
			throw new Error("the worktree isn't clean");
		before = {
			gitFile: readFileSync(join(dir, ".git"), "utf8"),
			head: git(dir, "rev-parse", "HEAD"),
			ignored: ignoredFiles(dir),
		};
	}

	const preamble = readFileSync(join(here, "worker.md"), "utf8");
	const allowed = options.allow.length ? `\nAllowed paths: ${options.allow.join(", ")}\n` : "";
	const started = Date.now();
	const tracked = trackRun({
		mode: options.mode,
		model: options.model,
		effort: options.effort,
		title: titleOf(task),
		folder: basename(dir),
		startedAt: started,
	});
	const run = await exec(entry, codexArgs(options, join(here, "schema.json")), {
		dir,
		env: cleanEnv(process.env, dir),
		input: `${preamble}${allowed}\n## Task\n${task}\n`,
		minutes: Number(options.minutes),
		onEvent: tracked.event,
	});
	const events = readEvents(run.stdout);
	let result = events.message;
	try {
		result = JSON.parse(events.message);
	} catch {
		// Not the schema's shape; report it as it is.
	}

	const report = {
		failed: undefined,
		log: undefined,
		outOfScope: undefined,
		hidden: undefined,
		warnings,
		changed: undefined,
		thread: options.mode === "edit" ? events.thread : undefined,
		model: `${options.model} ${options.effort}`,
		seconds: Math.round((Date.now() - started) / 1000),
		usage: events.usage,
		result,
	};
	const failed = run.timedOut || run.code !== 0 || !events.message;
	if (failed) {
		const log = join(tmpdir(), `codex-run-${started}.log`);
		writeFileSync(log, `${run.stdout}\n--- stderr ---\n${run.stderr}`);
		report.failed = run.timedOut ? "timed out" : events.errors[0] || `exit ${run.code}`;
		report.log = log;
	}
	let moved = false;
	if (before) {
		// Before any git call: a rewritten .git file would point git somewhere else.
		let gitFile = "";
		try {
			gitFile = readFileSync(join(dir, ".git"), "utf8");
		} catch {
			// Removed, or replaced by a folder.
		}
		if (gitFile !== before.gitFile)
			throw new Error(`the run rewrote ${join(dir, ".git")}: run no git or code there`);
		report.changed = statusFiles(dir, "-uall");
		report.outOfScope = outOfScope(report.changed, options.allow);
		const fresh = hiddenFiles(before.ignored, ignoredFiles(dir));
		if (fresh.length) {
			report.hidden = fresh.slice(0, 20);
			warnings.push(`${fresh.length} new ignored files (see hidden)`);
		}
		moved = git(dir, "rev-parse", "HEAD") !== before.head;
		if (moved) warnings.push("HEAD moved: Codex committed");
	}

	console.log(formatReport(report));
	const suspect = moved || report.outOfScope?.length || report.hidden;
	tracked.end(suspect ? "check" : failed ? "failed" : "done");
	process.exitCode = suspect ? 2 : failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
	main().catch((error) => {
		console.error(`codex run: ${error.message}`);
		process.exitCode = 2;
	});
}
