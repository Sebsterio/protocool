// Tests for run.mjs: `node --test .claude/skills/codex/run.test.mjs` (also run by the CI `hooks` job). No Codex needed.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
	activityOf,
	cleanEnv,
	codexArgs,
	formatReport,
	hiddenFiles,
	ignoredFiles,
	isTested,
	lineReader,
	outOfScope,
	parseArgs,
	readEvents,
	titleOf,
	trackRun,
} from "./run.mjs";

const ID = "01a270ec-c398-72b1-a1ff-43bf677539f4";
const edit = (...extra) =>
	parseArgs(["edit", "--dir", "../wo-x", "--allow", "client/src/", ...extra]);

test("every run is isolated from the user's Codex config and rules", () => {
	for (const options of [parseArgs(["lookup"]), edit(), edit("--resume", ID)]) {
		const args = codexArgs(options, "s.json");
		for (const flag of ["--ignore-user-config", "--ignore-rules", "plugins", "computer_use"])
			assert.ok(args.includes(flag), flag);
		assert.ok(args.includes('approval_policy="never"'));
		assert.ok(args.includes('web_search="disabled"'));
		assert.equal(args.at(-1), "-");
		assert.ok(!args.some((a) => /danger|--trust|--add-dir/.test(a)));
	}
});

test("lookups are read-only and edits write only the workspace, also when resumed", () => {
	const lookup = codexArgs(parseArgs(["lookup"]), "s.json");
	assert.equal(lookup[lookup.indexOf("-s") + 1], "read-only");
	const fresh = codexArgs(edit(), "s.json");
	assert.equal(fresh[fresh.indexOf("-s") + 1], "workspace-write");
	const resumed = codexArgs(edit("--resume", ID), "s.json");
	assert.ok(!resumed.includes("-s"));
	assert.ok(resumed.includes('sandbox_mode="workspace-write"'));
});

test("bad arguments are refused", () => {
	for (const argv of [
		[],
		["review"],
		["edit"],
		["edit", "--dir", "../wo-x"],
		["lookup", "--sandbox", "x"],
		["lookup", "--resume", ID],
		["edit", "--dir", "../wo-x", "--allow", "a", "--resume", "--last"],
	])
		assert.throws(() => parseArgs(argv), argv.join(" "));
});

test("tokens are dropped from the environment and the folder is marked safe", () => {
	const env = cleanEnv(
		{
			PATH: "p",
			USERPROFILE: "u",
			CLAUDE_CODE_MESSAGING_TOKEN: "x",
			ANTHROPIC_API_KEY: "x",
			GH_TOKEN: "x",
			MONGO_URI: "x",
			BETTER_AUTH_SECRET: "x",
			NPM_CONFIG__AUTH: "x",
			SMTP_PASS: "x",
			GIT_ASKPASS: "x",
			SSH_AUTH_SOCK: "x",
			DATABASE_URL: "x",
		},
		"C:\\repo\\wo-x"
	);
	assert.deepEqual(Object.keys(env).sort(), ["GIT_CONFIG_PARAMETERS", "PATH", "USERPROFILE"]);
	assert.equal(env.GIT_CONFIG_PARAMETERS, "'safe.directory=C:/repo/wo-x'");
});

test("changes outside the allowed paths, or to protected files, are out of scope", () => {
	const allow = ["client/src/utils", "shared/"];
	assert.deepEqual(outOfScope(["client/src/utils/date.ts", "shared/src/hlc.ts"], allow), []);
	const bad = [
		"client/src/utils-other.ts",
		"server/app.ts",
		"shared/package.json",
		"shared/vitest.config.ts",
		"shared/.npmrc",
		"shared/AGENTS.md",
		"shared/.claude/x.md",
		"shared/.codex/config.toml",
		"shared/.prettierrc.js",
		"shared/.stylelintrc.js",
		"shared/.gitattributes",
		"shared/.gitignore",
		"shared/.stylelintignore",
		"shared/.prettierignore",
		"shared/.eslintignore",
		"shared/.editorconfig",
		"scripts/vitest.mjs",
		"shared/nested-repo/",
		".nvmrc",
	];
	assert.deepEqual(outOfScope(bad, allow), bad);
});

test("a long answer can't push the wrapper's findings out of the report", () => {
	const text = formatReport({ outOfScope: ["x"], result: { summary: "y".repeat(9000) } }, 100);
	assert.ok(text.indexOf("outOfScope") < text.indexOf("yyy"));
	assert.ok(text.endsWith("(answer cut)"));
});

test("an untested Codex version needs an explicit flag", () => {
	assert.equal(edit().untested, undefined);
	assert.equal(edit("--untested-version", "--effort", "high").effort, "high");
});

test("new ignored files are reported, apart from the caches a normal run writes", () => {
	const after = [
		"node_modules/",
		"client/.stylelintcache",
		"a/tsconfig.tsbuildinfo",
		"t/evil.test.js",
	];
	assert.deepEqual(hiddenFiles(["node_modules/"], after), ["t/evil.test.js"]);
});

test("a new folder isn't hidden, a folder that ignores itself is", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "codex-run-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	execFileSync("git", ["init", "-q", dir]);
	for (const folder of ["plain", "hidden"]) {
		mkdirSync(join(dir, folder));
		writeFileSync(join(dir, folder, "a.test.js"), "");
	}
	writeFileSync(join(dir, "hidden", ".gitignore"), "*");
	assert.deepEqual(ignoredFiles(dir), ["hidden/"]);
});

test("only the exact tested version counts", () => {
	assert.ok(isTested("codex-cli 0.177.4"));
	assert.ok(!isTested("codex-cli 10.177.4"));
});

test("the report takes the last message, usage and errors from the event stream", () => {
	const lines = [
		{ type: "thread.started", thread_id: ID },
		{ type: "item.completed", item: { type: "agent_message", text: "first" } },
		{ type: "item.completed", item: { type: "agent_message", text: "last" } },
		{ type: "turn.completed", usage: { input_tokens: 1 } },
		{ type: "turn.failed", error: { message: "quota" } },
	];
	const report = readEvents(`not json\n${lines.map((l) => JSON.stringify(l)).join("\n")}`);
	assert.deepEqual(report, {
		thread: ID,
		message: "last",
		usage: { input_tokens: 1 },
		errors: ["quota"],
	});
});

test("the title is the task's first line, as plain short text", () => {
	assert.equal(titleOf("## List callers\nof x"), "List callers");
	assert.equal(titleOf("a\u001b[31mb"), "a [31mb");
	assert.equal(titleOf("y".repeat(200)).length, 80);
	assert.equal(titleOf("rg \u202eevil\u202c x\u2028y"), "rg  evil  x y");
	assert.equal(titleOf("😀".repeat(200)), `${"😀".repeat(79)}…`);
});

test("events say what Codex is doing", () => {
	const item = (type, fields) => activityOf({ type, item: fields });
	const command = {
		type: "command_execution",
		command: '"C:\\Windows\\powershell.exe" -NoProfile -Command "npm test"',
	};
	assert.equal(item("item.started", command), "running npm test");
	assert.equal(item("item.completed", command), "thinking");
	const change = { type: "file_change", changes: [{ path: "a/b.ts" }, { path: "c.ts" }] };
	assert.equal(item("item.completed", change), "editing b.ts, c.ts");
	assert.equal(item("item.completed", { type: "agent_message", text: "x" }), undefined);
	assert.equal(activityOf({ type: "thread.started" }), undefined);
	for (const changes of [[{ kind: "add" }], [null], "a.ts", undefined])
		assert.equal(item("item.started", { type: "file_change", changes }), "editing");
});

test("lines split across chunks are read whole", () => {
	const lines = [];
	const read = lineReader((line) => lines.push(line));
	for (const chunk of ["ab", "c\nd", "\n\ne"]) read(chunk);
	assert.deepEqual(lines, ["abc", "d", ""]);
});

test("the status file follows a run to its end", (t) => {
	const folder = mkdtempSync(join(tmpdir(), "codex-runs-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	const tracked = trackRun({ title: "x", startedAt: 1 }, folder);
	const [name, ...others] = readdirSync(folder);
	assert.deepEqual(others, []);
	const status = () => JSON.parse(readFileSync(join(folder, name), "utf8"));
	assert.equal(status().state, "running");
	tracked.event({ type: "turn.started" });
	assert.equal(status().activity, "thinking");
	tracked.end("done");
	tracked.end("failed");
	assert.equal(status().state, "done");
});

test("a status folder that can't be written doesn't stop a run", (t) => {
	const folder = mkdtempSync(join(tmpdir(), "codex-runs-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	writeFileSync(join(folder, "file"), "");
	const tracked = trackRun({ startedAt: 1 }, join(folder, "file"));
	tracked.end("done");
});

test("an error during a run ends the process and marks the status", (t) => {
	const folder = mkdtempSync(join(tmpdir(), "codex-runs-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	const script = `
		import { trackRun } from ${JSON.stringify(new URL("./run.mjs", import.meta.url).href)};
		trackRun({ startedAt: 1 }, ${JSON.stringify(folder)});
		Promise.reject(new Error("x")).catch(() => (process.exitCode = 2));
	`;
	const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
		timeout: 10_000,
	});
	assert.equal(run.status, 2);
	const [name] = readdirSync(folder);
	assert.equal(JSON.parse(readFileSync(join(folder, name), "utf8")).state, "check");
});

test("only old status files are removed", (t) => {
	const folder = mkdtempSync(join(tmpdir(), "codex-runs-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	mkdirSync(join(folder, "1-1.json"));
	for (const name of ["2-2.json", "notes.txt"]) writeFileSync(join(folder, name), "");
	for (const name of ["1-1.json", "2-2.json", "notes.txt"])
		utimesSync(join(folder, name), new Date(0), new Date(0));
	trackRun({ startedAt: 3 }, folder).end("done");
	assert.deepEqual(readdirSync(folder).sort(), ["1-1.json", `3-${process.pid}.json`, "notes.txt"]);
});
