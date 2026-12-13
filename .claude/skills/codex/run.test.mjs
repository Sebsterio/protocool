// Tests for run.mjs: `node --test .claude/skills/codex/run.test.mjs` (also run by the CI `hooks` job). No Codex needed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanEnv, codexArgs, outOfScope, parseArgs, readEvents } from "./run.mjs";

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
	];
	assert.deepEqual(outOfScope(bad, allow), bad);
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
