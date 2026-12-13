export type CodexRun = {
	id: string;
	state: "running" | "done" | "check" | "failed" | "lost";
	mode: string;
	model: string;
	effort: string;
	title: string;
	activity: string;
	seconds: number;
};

declare module "claude-code" {
	interface PluginState {
		"codex-runs": { runs: CodexRun[] };
	}
}
