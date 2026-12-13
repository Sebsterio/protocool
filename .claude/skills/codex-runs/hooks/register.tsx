import { atom, read, update } from "claude-code";
import type { Register } from "claude-code";

import type { CodexRun } from "../types";

// The status files the codex skill's run.mjs writes, one per run, in
// ~/.claude/codex-runs. This mod only reads them.

const runs = atom({ plugin: "codex-runs", key: "runs" } as const, []);

// A live run rewrites its file every 5 seconds.
const LOST_AFTER = 30_000;
// How long a finished or lost run stays listed.
const SHOWN_FOR = 60_000;

// run.mjs writes files far smaller than this, with fields of at most 80 characters.
const MAX_BYTES = 16_384;
const MAX_FIELD = 200;

const MARKS = {
	running: { mark: "●", color: "cyan" },
	done: { mark: "✓", color: "green" },
	check: { mark: "!", color: "yellow" },
	failed: { mark: "✗", color: "red" },
	lost: { mark: "?", color: "yellow" },
} as const;

const clean = (text: unknown) =>
	String(text ?? "")
		.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
		.slice(0, MAX_FIELD);

const elapsed = (seconds: number) =>
	seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

function isJson(text: string) {
	try {
		JSON.parse(text);
		return true;
	} catch {
		return false;
	}
}

// The run a status file describes, or null if it isn't one to list now.
function toRun(id: string, text: string, now: number): CodexRun | null {
	let file;
	try {
		file = JSON.parse(text);
	} catch {
		return null;
	}
	const { startedAt, updatedAt } = file ?? {};
	if (typeof startedAt !== "number" || typeof updatedAt !== "number") return null;

	const age = now - updatedAt;
	const isRunning = file.state === "running";
	const state = isRunning
		? age > LOST_AFTER
			? "lost"
			: "running"
		: Object.hasOwn(MARKS, file.state)
			? (file.state as CodexRun["state"])
			: "failed";
	if (state !== "running" && age > (isRunning ? LOST_AFTER : 0) + SHOWN_FOR) return null;

	return {
		id,
		state,
		mode: clean(file.mode),
		model: clean(file.model),
		effort: clean(file.effort),
		title: clean(file.title),
		activity: clean(file.activity),
		seconds: Math.max(0, Math.round(((state === "running" ? now : updatedAt) - startedAt) / 1000)),
	};
}

export const register: Register = (on) => {
	on("session.start", async ($, e, next) => {
		// Nothing to draw in a session nobody watches.
		if (!e.isInteractive) return next(e);

		const home = (await $.env.get("USERPROFILE")) ?? (await $.env.get("HOME")) ?? "";
		const folder = `${home}/.claude/codex-runs`;
		// The last whole text of each file: one read while it is being rewritten is empty or cut short.
		const whole = new Map<string, string>();
		let shown = "[]";

		const poll = async () => {
			const now = await $.clock.now();
			const found: CodexRun[] = [];
			// No folder yet means no runs.
			const entries = await $.fs.list(folder).catch(() => []);

			for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
				const isRecent = now - entry.mtimeMs <= LOST_AFTER + SHOWN_FOR;
				const isRunFile = entry.name.endsWith(".json") && entry.size <= MAX_BYTES;
				if (!isRunFile || !isRecent) continue;
				const text = await $.fs.read(`${folder}/${entry.name}`).catch(() => "");
				if (isJson(text)) whole.set(entry.name, text);
				const run = toRun(entry.name, whole.get(entry.name) ?? "", now);
				if (run) found.push(run);
			}

			// Written only when something changed, so an idle session isn't redrawn.
			const snapshot = JSON.stringify(found);
			if (snapshot === shown) return;
			await update($, runs, () => found);
			shown = snapshot;
		};

		// A poll that fails is tried again a second later.
		$.clock.every(1000, () => poll().catch(() => {}));

		return next(e);
	});

	on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
		const list = await read($, runs);
		if (e.props.hasSurvey || list.length === 0) return next(e);

		const { Box, Text } = $.ui.resolve(e);

		return (
			<Box flexDirection="column">
				{list.map((run) => (
					<Box flexDirection="column">
						<Text wrap="truncate">
							<Text color={MARKS[run.state].color}>{MARKS[run.state].mark} </Text>
							<Text bold>codex {run.mode}</Text>
							<Text dimColor>
								{"  "}
								{run.model} · {run.effort}
								{"  "}
								{elapsed(run.seconds)}
								{"  "}
							</Text>
							<Text>{run.title}</Text>
						</Text>
						{run.state === "running" && (
							<Text dimColor wrap="truncate">
								{"  └ "}
								{run.activity}
							</Text>
						)}
					</Box>
				))}
			</Box>
		);
	});
};
