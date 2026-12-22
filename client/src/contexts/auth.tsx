// The signed-in user and the account actions (Better Auth, ADR 0024). The user comes from the session cookie
// (`getSession`), never from the local database. The local data (ADR 0022) and the account meet here: signing in or up
// pushes what is on the device and pulls the account's data, and signing out or deleting the account clears the device.
import * as authApi from "@/api/auth.ts";
import type { SessionUser } from "@/api/auth.ts";
import { isApiError } from "@/api/call.ts";
import { useAlert } from "@/contexts/alert.tsx";
import { readDevice, watchDevice } from "@/data/device.ts";
import { joinDevice } from "@/data/local-data.ts";
import { OtherAccount, getMeta, getMode, listPending } from "@/data/meta.ts";
import { ensureStarter } from "@/data/protocols.ts";
import { clearLocalData, syncNow } from "@/sync/sync-service.ts";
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

interface AuthValue {
	user: SessionUser | null;
	/** True until the first session lookup has finished. */
	isLoading: boolean;
	/** The id of the user the sync may work for, without waiting for a render (the sync service asks at every trigger).
	 * Null until the device's data has been joined to that user's account. Stable. */
	userId: () => string | null;
	/** Looks the session up again (after the sync service met a 401 or a 409). Stable. */
	refresh: () => Promise<void>;
	/**
	 * Runs a request for the signed-in user, given their id to name in it. When the browser's session (409) or the device
	 * (`OtherAccount`) is another account's by now, it looks the session up again, so that this tab catches up, and throws
	 * an error that says so (#222). Stable.
	 */
	forAccount: <T>(request: (userId: string) => Promise<T>) => Promise<T>;
	signIn: (credentials: { email: string; password: string }) => Promise<void>;
	signUp: (details: { name: string; email: string; password: string }) => Promise<void>;
	/** Resolves false when the user chose to keep their unsent changes (nothing was done). Throws when the server
	 * couldn't be reached. */
	signOut: () => Promise<boolean>;
	deleteAccount: (password: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/**
 * The device's data meets the account's: everything on the device is queued for the server (a default the device
 * wrote itself carries the floor stamp, so it loses to the account's own), then the first sync runs; the starter
 * protocol comes back when the account has no protocol. `activate` makes the user the one the sync works for; it runs
 * only once the data is the account's (after a clear for another user), never before. Returns false when the user
 * chose to keep the previous account's unsent changes: nothing was changed.
 */
async function joinAccount(user: SessionUser, activate: () => void): Promise<boolean> {
	// The data on the device belongs to the account it last joined. Another user must not inherit it. Another tab can
	// change it at any point, so each round looks again.
	while (!(await joinDevice(user.id))) {
		const device = await readDevice();
		if (!device.owner || device.owner === user.id) continue;
		const unsent = await listPending();
		const n = unsent.length;
		if (
			n > 0 &&
			!window.confirm(
				`${n} ${n === 1 ? "change" : "changes"} from the previous account ${n === 1 ? "hasn't" : "haven't"} been sent and will be lost. Continue?`
			)
		)
			return false;
		// Another tab may have signed in since, and then the data is that session's: not ours to clear (#222)
		if ((await authApi.getSession())?.id !== user.id) throw new OtherAccount();
		await clearLocalData(device, unsent);
	}
	activate();
	await syncNow();
	await ensureStarter();
	return true;
}

const SESSION_EXPIRED = "Your session has expired. Sign in again to keep syncing.";
const SESSION_REPLACED =
	"This browser is signed in to another account now, so this tab has stopped syncing.";
const SIGNED_OUT = "You're signed out. Sign in again first.";

/** Asks before unsent changes are lost by logging out. */
const confirmLoss = (unsent: number) =>
	unsent === 0 ||
	window.confirm(
		`${unsent} ${unsent === 1 ? "change hasn't" : "changes haven't"} been sent and will be lost. Log out anyway?`
	);

export function AuthProvider({ children }: { children: ReactNode }) {
	const [user, setUser] = useState<SessionUser | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const userRef = useRef<SessionUser | null>(null);
	const { showAlert } = useAlert();

	const setSessionUser = useCallback((next: SessionUser | null) => {
		userRef.current = next;
		setUser(next);
	}, []);
	const userId = useCallback(() => userRef.current?.id ?? null, []);

	// The user kept the previous account's unsent changes: end the new session and leave the data alone. If the sign-out
	// fails the session stays, but the sync works only for the account the device holds, so nothing crosses over.
	const abandon = useCallback(
		async (session: SessionUser) => {
			setSessionUser(null);
			await authApi.signOut(session.id).catch((error: unknown) => {
				// Another tab has replaced that session already: it isn't ours to end
				if (isApiError(error) && error.status === 409) return;
				showAlert("Couldn't sign out. Check your connection and try again.");
			});
		},
		[setSessionUser, showAlert]
	);

	const refresh = useCallback(async () => {
		try {
			const session = await authApi.getSession();
			const owner = await getMeta("accountId");
			// Signed in before, but no session (#124) or another account's (#222) now: say so, keep the local data and the
			// outbox. When the data is gone too, there is nothing left to sync.
			const previous = userRef.current;
			if (previous && previous.id === owner && session?.id !== owner)
				showAlert(session ? SESSION_REPLACED : SESSION_EXPIRED);
			// A session of someone else than the account the device holds isn't ours to sync
			const next = session && session.id === owner ? session : null;
			setSessionUser(next);
			// A user this tab didn't sync for: start now, also when a refused sync has stopped the triggers
			if (next && next.id !== previous?.id) void syncNow();
		} catch {
			// Offline or the server is down: keep what we have.
		}
	}, [setSessionUser, showAlert]);

	const forAccount = useCallback<AuthValue["forAccount"]>(
		async (request) => {
			const id = userId();
			if (id === null) throw new Error(SIGNED_OUT);
			try {
				return await request(id);
			} catch (error) {
				const isRefused = isApiError(error) && error.status === 409;
				if (!isRefused && !(error instanceof OtherAccount)) throw error;
				await refresh();
				throw isRefused ? new OtherAccount({ cause: error }) : error;
			}
		},
		[userId, refresh]
	);

	// Another tab gave the device's data another owner: its session is this tab's too, so take that user over (`refresh`).
	// What this tab does itself has set the user by the time the change is seen here.
	useEffect(() => {
		let owner: string | null | undefined;
		return watchDevice(
			(device) => {
				const isFirst = owner === undefined;
				if (device.owner === owner) return;
				owner = device.owner;
				if (isFirst || owner === userId()) return;
				void refresh();
			},
			// The parts of the UI that read the database show the failure (A-4)
			() => undefined
		);
	}, [refresh, userId]);

	// The first lookup. A session without account mode (the database was cleared, the browser dropped it) joins the
	// account like a sign-in.
	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const session = await authApi.getSession();
				if (cancelled) return;
				const mode = await getMode();
				// Loading ends only once the session user is set (or there is none), so a signed-in start never shows the
				// signed-out screens
				if (!session) {
					setIsLoading(false);
					if (mode === "account") showAlert(SESSION_EXPIRED);
				} else if (mode === "account" && (await getMeta("accountId")) === session.id) {
					setSessionUser(session);
					setIsLoading(false);
					await syncNow();
				} else if (
					!(await joinAccount(session, () => {
						setSessionUser(session);
						setIsLoading(false);
					}))
				) {
					// The session is someone else's and the device keeps the previous account's data. abandon() clears the
					// session user at once, so loading ends without waiting for its sign-out request.
					const signedOut = abandon(session);
					setIsLoading(false);
					await signedOut;
				}
			} catch {
				if (!cancelled) setIsLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [setSessionUser, showAlert, abandon]);

	const signIn = useCallback<AuthValue["signIn"]>(
		async (credentials) => {
			const user = await authApi.signIn(credentials);
			if (!(await joinAccount(user, () => setSessionUser(user)))) await abandon(user);
		},
		[setSessionUser, abandon]
	);

	const signUp = useCallback<AuthValue["signUp"]>(
		async (details) => {
			const user = await authApi.signUp(details);
			if (!(await joinAccount(user, () => setSessionUser(user)))) await abandon(user);
		},
		[setSessionUser, abandon]
	);

	// Tries to send what is unsent first and asks before dropping what can't be sent. The session cookie is httpOnly, so
	// only the server can end it: if signing out fails (offline, server down) the user stays signed in and sees an
	// error, rather than looking signed out while the next load would sign them back in (#36). A 401 means there's no
	// session to end (it expired). When the device or the browser's session is another account's by now, nothing happens
	// to either (#222).
	const signOut = useCallback(
		() =>
			forAccount(async (id) => {
				const endSession = async () => {
					try {
						await authApi.signOut(id);
					} catch (error) {
						if (isApiError(error) && error.status === 409) throw error;
						if (!(isApiError(error) && error.status === 401))
							throw new Error("Couldn't sign out. Check your connection and try again.", {
								cause: error,
							});
					}
					setSessionUser(null);
				};
				const device = await readDevice();
				if (!device.owner) {
					// Another tab has cleared the device: nothing of this account is left to send or clear. That doesn't prove its
					// session has ended (Leave guest mode clears too), so end it all the same.
					await endSession();
					return true;
				}
				if (device.owner !== id) throw new OtherAccount();
				await syncNow();
				let unsent = await listPending();
				if (unsent.length > 0) {
					// Don't ask about losing changes when the server would refuse to sign out. Offline, it can't be known
					const session = await authApi.getSession().catch(() => null);
					if (session && session.id !== id) throw new OtherAccount();
				}
				if (!confirmLoss(unsent.length)) return false;
				await endSession();
				// A change that another tab saved since then can't be sent any more, so ask again. If the user keeps it, the
				// device is left as after an expired session. Data that was replaced meanwhile isn't ours to clear.
				while ((await clearLocalData(device, unsent)) === "more-unsent") {
					unsent = await listPending();
					if (!confirmLoss(unsent.length)) return false;
				}
				return true;
			}),
		[forAccount, setSessionUser]
	);

	// The server checks the password, then deletes the account, its data and its sessions; on failure nothing is
	// deleted. Only the device's data is left to clear.
	const deleteAccount = useCallback(
		(password: string) =>
			forAccount(async (id) => {
				const device = await readDevice();
				if (device.owner !== id) throw new OtherAccount();
				await authApi.deleteAccount(password, id);
				setSessionUser(null);
				await clearLocalData(device, "all");
			}),
		[forAccount, setSessionUser]
	);

	const value = useMemo(
		() => ({
			user,
			isLoading,
			userId,
			refresh,
			forAccount,
			signIn,
			signUp,
			signOut,
			deleteAccount,
		}),
		[user, isLoading, userId, refresh, forAccount, signIn, signUp, signOut, deleteAccount]
	);
	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
	const value = useContext(AuthContext);
	if (!value) throw new Error("useAuth needs an AuthProvider");
	return value;
}
