/**
 * The browser's Back closes the open dialog and stays on the page (A-22). While a dialog is open, the browser's history
 * has a few more steps, copies of the page's own. Back leaves one of them and the top dialog is told. A dialog that
 * closes takes the rest away.
 *
 * The router doesn't see the steps: a copy has the same address and the same `key`.
 *
 * There are several because Chrome's Back skips every step that a page adds before the user has touched it again: after a
 * Back that leaves a dialog open (it asks, or saves), only the next tap or key can add one.
 */
const STEPS = 3;
/** The state's field with the number of the step, from 1. The page's own entry has none. */
const MARK = "dialogStep";

interface Place {
	/** The router's id of the page's history entry. */
	key: unknown;
	step: number;
}
const stateOf = (state: unknown): Record<string, unknown> =>
	typeof state === "object" && state !== null ? { ...state } : {};
const placeOf = (state: unknown): Place => {
	const { key, [MARK]: step } = stateOf(state);
	return { key, step: typeof step === "number" ? step : 0 };
};
const here = () => placeOf(window.history.state);

/** What Back does while a dialog is open; null when none is. */
let onBack: (() => void) | null = null;
let last: Place = { key: undefined, step: 0 };
/** The user has tapped or typed since the last Back or Forward. */
let isTouched = true;
/** The app is going back to the page's own entry by itself. The timer is for a browser that drops this. */
let leaving: ReturnType<typeof setTimeout> | undefined;
let waiting: (() => void)[] = [];
let isStarted = false;

const LEAVING_MS = 1000;

/** Adds the steps or takes them away, as the dialogs that are open now need it. */
function update() {
	if (leaving !== undefined) return; // it runs again when that has ended
	last = here();
	if (!onBack) {
		if (last.step > 0) leave();
	} else if (isTouched) {
		while (last.step < STEPS) {
			last = { ...last, step: last.step + 1 };
			window.history.pushState({ ...stateOf(window.history.state), [MARK]: last.step }, "");
		}
	}
}

function leave() {
	// If the browser dropped it, going back again could leave the page when both arrive after all
	leaving = setTimeout(arrive, LEAVING_MS);
	window.history.go(-here().step);
}

function arrive() {
	clearTimeout(leaving);
	leaving = undefined;
	last = here();
	const callbacks = waiting;
	waiting = [];
	for (const callback of callbacks) callback();
}

// Not at once: a dialog that replaces another one comes with the next render
const later = () => void setTimeout(update);

function handlePopState({ state }: PopStateEvent) {
	if (leaving !== undefined) {
		arrive();
		return later();
	}
	const place = placeOf(state);
	const isBack = place.key === last.key && place.step < last.step;
	last = place;
	isTouched = false;
	// After a longer jump, the router closes the dialogs with their page
	if (isBack) onBack?.();
	later(); // also when Forward, or Back from a later page, has led to a step without its dialog
}

function handleTouch(e: Event) {
	// The browser doesn't count Escape as the user's touch
	if (e instanceof KeyboardEvent && e.key === "Escape") return;
	isTouched = true;
	if (onBack) later();
}

/** Also takes away the steps that a reload left behind. */
export function startDialogHistory() {
	if (isStarted) return;
	isStarted = true;
	window.addEventListener("popstate", handlePopState);
	window.addEventListener("pointerup", handleTouch, true);
	window.addEventListener("keydown", handleTouch, true);
	later();
}

/** Tells what Back does from now on: closes the top dialog, or null when none is open. */
export function setDialogBack(back: (() => void) | null) {
	startDialogHistory();
	onBack = back;
	later();
}

/**
 * Runs `navigate` once the app is on the page's own history entry: from a step, it would only go back to that page, or
 * replace the step instead of the page. For a navigation that follows on a dialog's closing.
 */
export function afterDialogStep(navigate: () => void) {
	if (here().step === 0) return navigate();
	waiting.push(navigate);
	if (leaving === undefined) leave();
}
