import { expect, mock, test } from "claude-code/testing";

const BAND = {
	plugin: "codex-runs",
	component: "AbovePrompt",
	surface: "terminal",
	props: {
		hasSurvey: false,
		bodyColumns: 120,
		isCollapsed: false,
		isWorking: true,
		maxRows: 20,
		scroll: { offset: 0, bodyRows: 20 },
		view: {},
	},
} as const;

const file = (fields: object) =>
	JSON.stringify({
		mode: "edit",
		model: "gpt-6.2-sol",
		effort: "medium",
		title: "Add tests",
		activity: "running npm test",
		state: "running",
		startedAt: 0,
		updatedAt: 100_000,
		...fields,
	});

test("it lists live runs, ends them and drops them", async ($, on) => {
	const clock = mock.clock(on, { now: 100_000 });
	mock.env(on, { USERPROFILE: "C:/u" });
	let text = file({});
	on("session.start", (_, e) => ({ cwd: e.cwd }));
	on("fs.list", () => ({
		value: [{ name: "a.json", kind: "file", size: 1, mtimeMs: clock.now(), isLink: false }],
	}));
	on("fs.read", () => ({ value: text }));
	on("ui.render", ($, e) => {
		const { Text } = $.ui.resolve(e);
		return <Text>nothing</Text>;
	});

	await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	await clock.advance(1000);
	const ui = await $.ui.mount(BAND);
	const shown = async (pattern: RegExp) =>
		(await ui.find({ type: "Text", text: pattern })) !== undefined;

	expect(await shown(/codex edit/)).toBe(true);
	expect(await shown(/running npm test/)).toBe(true);

	// Read while being rewritten: the run stays listed.
	const whole = text;
	text = "";
	await clock.advance(1000);
	expect(await shown(/running npm test/)).toBe(true);
	text = whole;

	// No heartbeat: the run is shown as lost, without its activity.
	await clock.advance(40_000);
	expect(await shown(/\?/)).toBe(true);
	expect(await shown(/running npm test/)).toBe(false);

	text = file({ state: "done", activity: "", updatedAt: clock.now() });
	await clock.advance(1000);
	expect(await shown(/✓/)).toBe(true);

	await clock.advance(70_000);
	expect(await shown(/codex edit/)).toBe(false);
	await ui.unmount();
});
