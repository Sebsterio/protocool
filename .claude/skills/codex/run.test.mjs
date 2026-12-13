// Tests for run.mjs: `node --test .claude/skills/codex/run.test.mjs` (also run by the CI `hooks` job). No Codex needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
	cleanEnv,
	codexArgs,
	formatReport,
	hiddenFiles,
	ignoredFiles,
	isTested,
	outOfScope,
	parseArgs,
	readEvents,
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
