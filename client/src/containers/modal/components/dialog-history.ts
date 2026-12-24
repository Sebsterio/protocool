/**
 * The browser's Back closes the open dialog and stays on the page (A-22). While a dialog is open, the browser's history
 * has one more step, a copy of the page's own. Back leaves that step and lands on the page itself, and the top dialog
 * is told; if a dialog is still open then, the step is put back. A dialog that closes in another way takes the step away.
 *
 * The router doesn't see the step: the copy has the same address and the same `key`. However many dialogs are open,
 * there is one step.
 */
const MARK = "dialogStep";

interface Page {
	/** The router's id of the page's history entry. */
	key?: unknown;
}
const stateOf = (state: unknown): Record<string, unknown> =>
	typeof state === "object" && state !== null ? { ...state } : {};
const isStep = (state: unknown) => MARK in stateOf(state);

/** What Back does while a dialog is open; null when none is. */
let onBack: (() => void) | null = null;
/** The page that the step belongs to, while the app is on the step. */
let page: Page | null = null;
/** The app is going back from the step by itself. The timer is for a browser that drops this. */
let leaving: ReturnType<typeof setTimeout> | undefined;
let waiting: (() => void)[] = [];
let isStarted = false;

const LEAVING_MS = 500;

/** Puts the step there or takes it away, as the dialogs that are open now need it. */
function update() {
	if (leaving !== undefined) return; // it runs again when that has ended
	const { state } = window.history;
	if (onBack && !isStep(state)) {
		page = { key: stateOf(state).key };
		window.history.pushState({ ...stateOf(state), [MARK]: true }, "");
	} else if (!onBack && isStep(state)) leave();
}

function leave() {
	page = null;
	leaving = setTimeout(arrive, LEAVING_MS);
	window.history.back();
}

function arrive() {
	clearTimeout(leaving);
	leaving = undefined;
	const callbacks = waiting;
	waiting = [];
	for (const callback of callbacks) callback();
	later();
}

// Not at once: a dialog that replaces another one, or a question that Back opens, comes with the next render
const later = () => void setTimeout(update);

function handlePopState({ state }: PopStateEvent) {
	if (leaving !== undefined) return arrive();
	const isBack = page !== null && !isStep(state) && stateOf(state).key === page.key;
	page = null;
	// After a longer jump, the router closes the dialogs with their page
	if (isBack) onBack?.();
	later(); // also when Forward, or Back from a later page, has led to a step without its dialog
}

/** Also takes away a step that a reload left behind. */
export function startDialogHistory() {
	if (isStarted) return;
	isStarted = true;
	window.addEventListener("popstate", handlePopState);
	later();
}

/** Tells what Back does from now on: closes the top dialog, or null when none is open. */
export function setDialogBack(back: (() => void) | null) {
	startDialogHistory();
	onBack = back;
	later();
}

/**
 * Runs `navigate` once the app is on the page's own history entry: from the step, it would only go back to that page, or
 * replace the step instead of the page. For a navigation that follows on a dialog's closing.
 */
export function afterDialogStep(navigate: () => void) {
	if (!isStep(window.history.state)) return navigate();
	waiting.push(navigate);
	if (leaving === undefined) leave();
}
