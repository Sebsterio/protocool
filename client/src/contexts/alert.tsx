// The alert (the banner at the top of the app). One message at a time; a new one replaces the old one. Replaces the
// Redux `error` slice.
import { isApiError } from "@/api/call.ts";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ReactNode } from "react";

export type AlertKind = "error" | "confirmation";

interface AlertMessage {
	message: string;
	kind: AlertKind;
}

interface AlertValue {
	alert: AlertMessage | null;
	showAlert: (message: string, kind?: AlertKind) => void;
	/** Takes the message away; with `only`, unless another one has replaced that message. */
	clearAlert: (only?: string) => void;
}

const AlertContext = createContext<AlertValue | null>(null);

/** The text of a failure: the server's message for an ApiError, otherwise the error's own. */
export function errorMessage(error: unknown): string {
	if (isApiError(error)) return error.body?.error?.message ?? error.message;
	if (error instanceof Error) return error.message || "UNKNOWN_ERROR";
	return String(error) || "UNKNOWN_ERROR";
}

export function AlertProvider({ children }: { children: ReactNode }) {
	const [alert, setAlert] = useState<AlertMessage | null>(null);
	const showAlert = useCallback((message: string, kind: AlertKind = "error") => {
		setAlert({ message, kind });
	}, []);
	const clearAlert = useCallback((only?: string) => {
		setAlert((current) => (only === undefined || only === current?.message ? null : current));
	}, []);
	const value = useMemo(() => ({ alert, showAlert, clearAlert }), [alert, showAlert, clearAlert]);
	return <AlertContext.Provider value={value}>{children}</AlertContext.Provider>;
}

export function useAlert(): AlertValue {
	const value = useContext(AlertContext);
	if (!value) throw new Error("useAlert needs an AlertProvider");
	return value;
}

/** Runs a data-layer write that nothing waits on and shows its failure as an alert (ADR 0034, section 4). */
export function useReport(): (work: () => Promise<unknown>) => void {
	const { showAlert } = useAlert();
	return useCallback(
		(work) => {
			work().catch((error: unknown) => showAlert(errorMessage(error)));
		},
		[showAlert]
	);
}

/**
 * Shows a failure while there is one. Pass null while it is tried again: that takes the alert away, so that a second
 * failure is announced again.
 */
export function useErrorAlert(error: unknown) {
	const { showAlert, clearAlert } = useAlert();
	useEffect(() => {
		if (!error) return;
		const message = errorMessage(error);
		showAlert(message);
		return () => clearAlert(message);
	}, [error, showAlert, clearAlert]);
}

export interface Commit {
	/** Whether the work is under way: whatever started it is blocked meanwhile. */
	isPending: boolean;
	/**
	 * Runs the work unless one is already under way, and shows its failure as an alert. Trying again takes that alert
	 * away: it no longer holds after a success, and a second failure is announced again.
	 */
	commit: (work: () => Promise<void>) => Promise<void>;
}

/**
 * For a data-layer write that the next step depends on (ADR 0034, section 4). The work awaits the write and then takes
 * that step (closes the editor, resets the form), so a failed write skips it and the draft stays.
 */
export function useCommit(): Commit {
	const { showAlert, clearAlert } = useAlert();
	const [isPending, setIsPending] = useState(false);
	// Besides the state: a second click can come before the next render
	const running = useRef(false);
	const failure = useRef<string | null>(null);
	const commit = useCallback(
		async (work: () => Promise<void>) => {
			if (running.current) return;
			running.current = true;
			setIsPending(true);
			if (failure.current !== null) clearAlert(failure.current);
			failure.current = null;
			try {
				await work();
			} catch (error) {
				failure.current = errorMessage(error);
				showAlert(failure.current);
			} finally {
				running.current = false;
				setIsPending(false);
			}
		},
		[showAlert, clearAlert]
	);
	return useMemo(() => ({ isPending, commit }), [isPending, commit]);
}
