// The signed-in user and the account actions (Better Auth, ADR 0024). The user comes from the session cookie
// (`getSession`), never from the local database. The local data (ADR 0022) and the account meet here: signing in or up
// pushes what is on the device and pulls the account's data, and signing out or deleting the account clears the device.
import * as authApi from "@/api/auth.ts";
import type { SessionUser } from "@/api/auth.ts";
import { NO_ANSWER, isApiError } from "@/api/call.ts";
import { errorMessage, useAlert } from "@/contexts/alert.tsx";
import { readDevice, readShownDevice, watchDevice } from "@/data/device.ts";
import type { Device } from "@/data/device.ts";
import { joinDevice, startGuest } from "@/data/local-data.ts";
import { OtherAccount, getMeta, getMode, listPending } from "@/data/meta.ts";
import type { Unsent } from "@/data/meta.ts";
import { ensureStarter } from "@/data/protocols.ts";
import { clearLocalData, leaveGuestMode, syncNow } from "@/sync/sync-service.ts";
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
	/** True until the first session lookup has finished, or has taken too long. */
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
	/** `onUser` runs as soon as there is a user, before the first sync has ended. The same for `signUp`. */
	signIn: (credentials: { email: string; password: string }, onUser?: () => void) => Promise<void>;
	signUp: (
		details: { name: string; email: string; password: string },
		onUser?: () => void
	) => Promise<void>;
	/**
	 * Resolves false when the user chose to keep their unsent changes: nothing was done, or, for a change that another tab
	 * saved while the session was ending, the user is signed out and the device keeps the data. Throws when the server
	 * couldn't be reached.
	 */
	signOut: () => Promise<boolean>;
	/** Uses the device without an account: the same database, no sync (ADR 0022). When the session turns out to be the
	 * account's whose data the device holds, the user is signed in instead. */
	continueAsGuest: () => Promise<void>;
	/** "Leave guest mode" (A-9). Ends a session that went on meanwhile, which would open the account at the next start.
	 * `device` is what it held when the user was asked. Throws when nothing was deleted. */
	leaveGuest: (device: Device) => Promise<void>;
	/** Sets a new password, which logs the user out on all other devices. */
	changePassword: (passwords: { password: string; newPassword: string }) => Promise<void>;
	/** Logs the user out on all other devices. Those keep their copy of the data until it is cleared there. */
	signOutElsewhere: () => Promise<void>;
	/** Rejects with an error that says so when the account is, or may be, deleted but the device still holds its data. */
	deleteAccount: (password: string) => Promise<void>;
	/** "Clear this device": deletes the data of an account whose session has ended. `device` is what it held when the user
	 * was asked. Throws when nothing was deleted. */
	clearDevice: (device: Device) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/**
 * The device's data meets the account's: everything on the device is queued for the server (a default the device
 * wrote itself carries the floor stamp, so it loses to the account's own), then the first sync runs; the starter
 * protocol comes back when the account has no protocol. `activate` makes the user the one the sync works for; it runs
 * only once the data is the account's (after a clear for another user), never before. Returns false when the user
 * chose to keep the other account's data: nothing was changed.
 */
async function joinAccount(user: SessionUser, activate: () => void): Promise<boolean> {
	// The data on the device belongs to the account it last joined. Another user must not inherit it. Another tab can
	// change it at any point, so each round looks again.
	while (!(await joinDevice(user.id))) {
		const device = await readDevice();
		if (!device.owner || device.owner === user.id) continue;
		// Also when nothing is unsent: if that account was deleted, this is the last copy (#348)
		const unsent = await listPending();
		if (!confirmReplace(unsent.length)) return false;
		// Another tab may have signed in since, and then the data is that session's: not ours to clear (#222)
		const session = await authApi.getSession().catch((cause: unknown) => {
			throw new Error(NOT_JOINED, { cause });
		});
		if (session?.id !== user.id) throw new OtherAccount();
		await clearLocalData(device, unsent);
	}
	activate();
	await syncNow();
	await ensureStarter();
	return true;
}

const NOT_JOINED =
	"Couldn't sign you in, and nothing was deleted. Check your connection, then log in.";
const SESSION_EXPIRED = "Your session has expired. Sign in again to keep syncing.";
const SESSION_REPLACED =
	"This browser is signed in to another account now, so this tab has stopped syncing.";
const SIGN_OUT_FAILED = "Couldn't sign out. Check your connection and try again.";
export const SIGNED_OUT = "You're signed out. Sign in again first.";
const CHANGING_PASSWORD = "Your password is still being changed. Try again in a moment.";
const ACCOUNT_BUSY =
	"Your password wasn't changed: something else is still running for your account. Try again in a moment.";
const PASSWORD_NOT_CONFIRMED =
	"The server didn't confirm the new password, and you're still logged in. Try again in a moment.";
const PASSWORD_UNKNOWN =
	"The server didn't answer properly, so your password may or may not be changed. Try again in a moment.";
const MAYBE_NEW_PASSWORD =
	"You're logged out, and your password may be changed. Log in with the new one. If that fails, use the old one.";

// The way back when clearing the device fails after the session has ended (#223): the Account page offers it
const CLEAR_AGAIN = 'To delete its data here, use "Clear this device".';
const LOGGED_OUT_NOT_CLEARED = `You're logged out, but this device still holds your account's data. ${CLEAR_AGAIN}`;
const DELETED_NOT_CLEARED = `Your account was deleted, but this device still holds its data. ${CLEAR_AGAIN}`;
// Sent, but not confirmed: only the answer may have been lost
const IF_NO_LOGIN = "If you can't log in any more, your account is deleted.";
const MAYBE_DELETED = `Your session has ended, and the server didn't confirm the deletion. ${IF_NO_LOGIN}`;
const MAYBE_DELETED_REPLACED = `This browser is signed in to another account now, and the server didn't confirm the deletion. ${IF_NO_LOGIN}`;
const NOT_CONFIRMED =
	"The server didn't confirm the deletion, and you're still logged in. Try again in a moment.";
const UNKNOWN_IF_DELETED =
	"The server didn't answer properly, so your account may or may not be deleted. Try again in a moment.";
const SESSION_UNKNOWN =
	"Nothing was deleted: couldn't check whether you're still logged in. Check your connection and try again.";
const STILL_SESSION =
	"Nothing was deleted: you're still logged in to an account, and logging out didn't work. Check your connection and try again.";
const SIGNED_IN_AGAIN =
	"Nothing was deleted: you're signed in again. Log out to clear this device.";
const DEVICE_CHANGED = "Nothing was deleted: the data on this device changed meanwhile.";

const CHANGES_KEPT = "The unsent changes are still on this device. Log in again to send them.";

const NOT_LOGGED_IN_YET =
	"Your account was created, but nothing was deleted from this device, so you're not using that account here.";

/** Not that all was sent: the server may have lost it since, or the account may be gone (#439). */
export const NONE_UNSENT = "Unsent changes: none.";

/** Asks before another account's data makes room for the one that is signing in (#348), as "Clear this device" does. */
const confirmReplace = (unsent: number) =>
	window.confirm(
		[
			"This device holds another account's data. To log you in, all entries and protocols on this device will be deleted, also what was changed here as a guest. This can't be undone.",
			unsent > 0 ? `Unsent changes: ${unsent}. They can't be recovered.` : NONE_UNSENT,
			"To keep it, cancel and log in to that account. If that account doesn't exist any more, this may be the last copy of its data: cancel, and continue as guest to use it.",
			"Delete the data and log in?",
		].join("\n\n")
	);
/** Asks before unsent changes are lost by logging out. */
const confirmLoss = (unsent: number) =>
	unsent === 0 ||
	window.confirm(
		`${unsent} ${unsent === 1 ? "change hasn't" : "changes haven't"} been sent and will be lost. Log out anyway?`
	);
/** The same once the session has ended, about changes that another tab saved in the meantime. */
const confirmLateLoss = (unsent: number) =>
	unsent === 0 ||
	window.confirm(
		`You're logged out, but ${unsent} ${unsent === 1 ? "change" : "changes"} saved in another tab ${unsent === 1 ? "hasn't" : "haven't"} been sent. Delete ${unsent === 1 ? "it" : "them"} from this device?`
	);

/**
 * Clears the device for a user whose session has ended, for as long as it is theirs: another tab can have cleared it and
 * signed them in again since. Data of anyone else isn't theirs to clear. Resolves false when the user keeps a change they
 * hadn't been asked about.
 */
async function clearOwn(userId: string, device: Device, agreed: Unsent | "all"): Promise<boolean> {
	while (device.owner === userId) {
		const result = await clearLocalData(device, agreed);
		if (result === "cleared") return true;
		if (result === "more-unsent") {
			agreed = await listPending();
			if (!confirmLateLoss(agreed.length)) return false;
		}
		device = await readDevice();
	}
	return true;
}

/** `clearOwn` for a user who is signed out by now: a failure says that the data is still here. */
const clearAfter = (ended: string, ...args: Parameters<typeof clearOwn>): Promise<boolean> =>
	clearOwn(...args).catch((cause: unknown) => {
		throw new Error(ended, { cause });
	});

/** How long to wait before looking the session up again when the server couldn't be reached. */
const LOOKUP_RETRY_MS = 5000;
/** How long the start, "Continue as guest", "Leave guest mode" and "Clear this device" wait for the session lookup. */
const BRIEF_LOOKUP_MS = 3000;
/** What the lookup gives, or undefined when it takes longer than that. */
const briefly = <T,>(lookup: Promise<T>): Promise<T | undefined> =>
	Promise.race([
		lookup,
		new Promise<undefined>((resolve) => setTimeout(resolve, BRIEF_LOOKUP_MS, undefined)),
	]);

export function AuthProvider({ children }: { children: ReactNode }) {
	const [user, setUser] = useState<SessionUser | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const userRef = useRef<SessionUser | null>(null);
	const { showAlert, clearAlert } = useAlert();

	// Counts what decides who the user is. A session lookup applies only if nothing has decided it since it started: an
	// older answer that arrives late would undo a newer one
	const decisions = useRef(0);

	// The log ins and sign-ups. A lookup says nothing about the session when the user starts one before it has answered:
	// they are past it, and the alert would hide why their log in failed (#345). Once they are signed in, it is news again
	const logins = useRef({ started: 0, underWay: 0 });

	// The user whose deletion was sent and not confirmed. When their session turns out to be gone, that is the likely reason
	const unconfirmedDeletion = useRef<string | null>(null);
	/** The user whose new password the server may have set without this tab getting the answer. */
	const unconfirmedPassword = useRef<string | null>(null);

	// The start couldn't reach the server, and nothing has told since who the user is
	const isUnanswered = useRef(false);

	const setSessionUser = useCallback((next: SessionUser | null) => {
		decisions.current++;
		isUnanswered.current = false;
		userRef.current = next;
		setUser(next);
	}, []);
	const userId = useCallback(() => userRef.current?.id ?? null, []);
	// What a lookup on the way to an action said about the session no longer matters once the action has succeeded
	const clearSessionAlerts = useCallback(() => {
		for (const old of [SESSION_EXPIRED, SESSION_REPLACED, MAYBE_NEW_PASSWORD]) clearAlert(old);
	}, [clearAlert]);

	// The user kept the other account's data: end the new session and leave the data alone. If the sign-out fails the
	// session stays, but the sync works only for the account the device holds, so nothing crosses over.
	const abandon = useCallback(
		async (session: SessionUser, isNew = false) => {
			setSessionUser(null);
			clearAlert(SESSION_REPLACED); // that session is the one that ends here
			if (isNew) showAlert(NOT_LOGGED_IN_YET);
			await authApi.signOut(session.id).catch((error: unknown) => {
				// Another tab has replaced that session already: it isn't ours to end
				if (isApiError(error) && error.status === 409) return;
				showAlert(`${isNew ? "Your account was created. " : ""}${SIGN_OUT_FAILED}`);
			});
		},
		[clearAlert, setSessionUser, showAlert]
	);

	/**
	 * Looks the session up again. Resolves false when the server couldn't be reached: then nothing changes. A lookup that a
	 * newer one has overtaken changes nothing either, and resolves as the newer one does.
	 */
	const newestLookup = useRef<Promise<boolean> | null>(null);
	const lookUp = useCallback(() => {
		const mine = ++decisions.current;
		const isOvertaken = () => decisions.current !== mine;
		const { started, underWay } = logins.current;
		const isLoggingIn = () => underWay > 0 || logins.current.started !== started;
		const run = async (): Promise<boolean> => {
			try {
				const hadOwner = !!(await getMeta("accountId"));
				const session = await authApi.getSession();
				// The device was cleared, but the session goes on: join them, as a reload would. Not when it was cleared during
				// the lookup, since a logout elsewhere does that right after it has ended the session
				const isUnclaimed = !hadOwner && (await getMode()) !== "guest";
				if (isOvertaken()) return overtaken();
				if (session && isUnclaimed) await joinDevice(session.id);
				const owner = await getMeta("accountId");
				const isGuest = (await getMode()) === "guest";
				if (isOvertaken()) return overtaken();
				// Signed in before, but no session (#124) or another account's (#222) now: say so, keep the local data and the
				// outbox. When the data is gone too, there is nothing left to sync. After a start without an answer (#225), the
				// device's account is all that is known of who was signed in.
				const previous = userRef.current;
				const wasOwner = previous ? previous.id === owner : isUnanswered.current && !isGuest;
				if (owner && wasOwner && session?.id !== owner && (previous || !isLoggingIn()))
					showAlert(
						session
							? SESSION_REPLACED
							: unconfirmedDeletion.current === owner
								? `${MAYBE_DELETED} ${CLEAR_AGAIN}`
								: unconfirmedPassword.current === owner
									? MAYBE_NEW_PASSWORD
									: SESSION_EXPIRED
					);
				// A session of someone else than the account the device holds isn't ours to sync. In guest mode nothing syncs, so
				// the tab mustn't look signed in
				const next = session && session.id === owner && !isGuest ? session : null;
				setSessionUser(next);
				// A user this tab didn't sync for: start now, also when a refused sync has stopped the triggers
				if (next && next.id !== previous?.id) void syncNow();
				return true;
			} catch {
				// Offline or the server is down: keep what we have.
				return isOvertaken() ? overtaken() : false;
			}
		};
		const self = run();
		newestLookup.current = self;
		// Without a newer lookup, something else has decided who the user is
		const overtaken = () => (newestLookup.current === self ? true : (newestLookup.current ?? true));
		return self;
	}, [setSessionUser, showAlert]);
	const refresh = useCallback(async () => void (await lookUp()), [lookUp]);

	// Looks up until the server answers: this tab has no user meanwhile
	const [follows, setFollows] = useState(0);
	const follow = useCallback(() => setFollows((n) => n + 1), []);
	useEffect(() => {
		if (follows === 0) return;
		let stopped = false;
		let retry: ReturnType<typeof setTimeout> | undefined;
		// From the start: a request from before the connection came back may hang
		window.addEventListener("online", follow);
		void lookUp().then((isDone) => {
			if (stopped) return;
			if (isDone) window.removeEventListener("online", follow);
			else retry = setTimeout(follow, LOOKUP_RETRY_MS);
		});
		return () => {
			stopped = true;
			clearTimeout(retry);
			window.removeEventListener("online", follow);
		};
	}, [follows, follow, lookUp]);

	// This user's session has ended. When the tab is another user's by then, or is still finding out, look again: the
	// answer that ended the session has deleted the browser's cookie, whoever's it was (#297)
	const dropUser = useCallback(
		(id: string) => {
			if (userId() === id) setSessionUser(null);
			else follow();
		},
		[follow, setSessionUser, userId]
	);

	const isChangingPassword = useRef(false);
	const running = useRef(0); // requests for the account
	const forAccount = useCallback<AuthValue["forAccount"]>(
		async (request) => {
			const id = userId();
			if (id === null) throw new Error(SIGNED_OUT);
			// This browser's session is being replaced: a request with the old one would fail, or its answer end the new one
			if (isChangingPassword.current) throw new Error(CHANGING_PASSWORD);
			running.current += 1;
			try {
				return await request(id);
			} catch (error) {
				const isRefused = isApiError(error) && error.status === 409;
				if (!isRefused && !(error instanceof OtherAccount)) throw error;
				await refresh();
				throw isRefused ? new OtherAccount({ cause: error }) : error;
			} finally {
				running.current -= 1;
			}
		},
		[userId, refresh]
	);

	// Another tab gave the device's data another owner, or none. This tab's user goes at once: the UI shows the new data
	// from here on, and what is saved into it must not look like theirs. The other tab's session is this tab's too, so look
	// up whose it is. What this tab does itself has set the user by the time the change is seen here.
	const isLeaving = useRef(false);
	useEffect(() => {
		let owner: string | null | undefined;
		return watchDevice(
			(device) => {
				const isFirst = owner === undefined;
				if (device.owner === owner) return;
				owner = device.owner;
				if (isFirst || owner === userId()) return;
				setSessionUser(null);
				// Log out is ending the session, unless someone has signed in since. It looks up itself when that fails
				if (!isLeaving.current || owner) follow();
			},
			// The parts of the UI that read the database show the failure (A-4)
			() => undefined
		);
	}, [follow, setSessionUser, userId]);

	// The first lookup. A session on a device without a mode (the database was cleared, the browser dropped it) or with
	// another account's data joins the account like a sign-in. When the server can't be reached, the app opens with the
	// device's data, and the lookup is made again until there is an answer, so that the sync starts without a reload
	// (#225). The same when the server is slow: the data is on the device, so the app doesn't wait for long. A guest has
	// nothing to sync, so the app doesn't ask at all.
	useEffect(() => {
		let cancelled = false;
		let hasSession = false;
		(async () => {
			try {
				// Whatever the session is, the choice holds: the device's data goes to an account only when they log in (A-6)
				// A mode that can't be read shows below, once the session is known
				const isGuest = (await getMode().catch(() => undefined)) === "guest";
				if (cancelled) return;
				if (isGuest) return setIsLoading(false);
				const session = await briefly(authApi.getSession()).catch(() => undefined);
				if (cancelled) return;
				hasSession = !!session;
				const mode = await getMode();
				if (session === undefined) {
					setIsLoading(false);
					// Unless the user has signed in or chosen guest mode meanwhile
					if (mode === "guest" || userRef.current) return;
					isUnanswered.current = true;
					follow();
					return;
				}
				// Loading ends only once the session user is set (or there is none), so a signed-in start never shows the
				// signed-out screens
				if (!session) {
					setIsLoading(false);
					if (mode === "account") showAlert(SESSION_EXPIRED);
				} else if (mode === "guest") {
					// They chose it in another tab meanwhile
					setIsLoading(false);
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
			} catch (error) {
				if (cancelled) return;
				setIsLoading(false);
				// Why the user isn't signed in. Without a session nobody was to be, and what failed to be read is for the page
				// to show (A-4)
				if (hasSession) showAlert(errorMessage(error));
				// The session has ended or been replaced in another tab since: whose this tab is now
				if (error instanceof OtherAccount) follow();
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [setSessionUser, showAlert, abandon, follow]);

	const join = useCallback(
		async (user: SessionUser, isNew: boolean, onUser?: () => void) => {
			unconfirmedDeletion.current = null; // the account they signed in to exists
			unconfirmedPassword.current = null; // and they know its password
			try {
				const activate = () => {
					setSessionUser(user);
					clearSessionAlerts();
					onUser?.();
				};
				if (await joinAccount(user, activate)) return;
				await abandon(user, isNew);
			} catch (error) {
				// Another tab has signed someone in since: this tab is theirs too
				if (error instanceof OtherAccount) await refresh();
				throw error;
			}
		},
		[setSessionUser, clearSessionAlerts, abandon, refresh]
	);
	const logIn = useCallback(
		async (request: Promise<SessionUser>, isNew: boolean, onUser?: () => void) => {
			logins.current.started++;
			logins.current.underWay++;
			try {
				await join(await request, isNew, onUser);
			} finally {
				logins.current.underWay--;
			}
		},
		[join]
	);
	const signIn = useCallback<AuthValue["signIn"]>(
		(credentials, onUser) => logIn(authApi.signIn(credentials), false, onUser),
		[logIn]
	);
	const signUp = useCallback<AuthValue["signUp"]>(
		(details, onUser) => logIn(authApi.signUp(details), true, onUser),
		[logIn]
	);

	// Another tab may have signed in to the device's account again. When the server can't be reached (false) or is slow to
	// answer (undefined), this tab's user stays as they were
	const lookUpBriefly = useCallback(() => briefly(lookUp()), [lookUp]);

	const continueAsGuest = useCallback(async () => {
		const device = await readShownDevice();
		// Guest mode would stop the sync of an account that is signed in again. Without an owner there is nothing to ask
		// about. When the lookup gives no answer, the choice holds
		if (device.owner) await lookUpBriefly();
		if (userId() !== null) return;
		setSessionUser(null); // an answer that is still on its way comes too late
		try {
			await startGuest(device);
		} catch (error) {
			follow(); // another tab has changed the device
			throw error;
		}
		clearSessionAlerts();
	}, [clearSessionAlerts, follow, lookUpBriefly, setSessionUser, userId]);

	// The session was ended on purpose, so what the sync's lookup said about it on the way no longer holds. Any other alert
	// is still news to the user
	const clearEndedAlerts = useCallback(() => {
		for (const old of [SESSION_EXPIRED, `${MAYBE_DELETED} ${CLEAR_AGAIN}`]) clearAlert(old);
	}, [clearAlert]);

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
							throw new Error(SIGN_OUT_FAILED, { cause: error });
					}
					dropUser(id);
				};
				// If the user keeps a change that another tab saved since then, the device is left as after an expired session
				const clear = async (device: Device, agreed: Unsent) => {
					const isCleared = await clearAfter(LOGGED_OUT_NOT_CLEARED, id, device, agreed);
					if (!isCleared) showAlert(CHANGES_KEPT);
					else clearEndedAlerts();
					return isCleared;
				};
				const device = await readDevice();
				if (!device.owner) {
					// Another tab has cleared the device: nothing of this account is left to send. That doesn't prove its session
					// has ended (Leave guest mode clears too), so end it all the same.
					isLeaving.current = true;
					try {
						await endSession();
					} catch (error) {
						follow();
						throw error;
					} finally {
						isLeaving.current = false;
					}
					return clear(await readDevice(), []);
				}
				if (device.owner !== id) throw new OtherAccount();
				await syncNow({ withHeld: true });
				const unsent = await listPending();
				if (unsent.length > 0) {
					// Don't ask about losing changes when the server would refuse to sign out. Offline, it can't be known
					const session = await authApi.getSession().catch(() => null);
					if (session && session.id !== id) throw new OtherAccount();
				}
				if (!confirmLoss(unsent.length)) return false;
				await endSession();
				return clear(device, unsent);
			}),
		[clearEndedAlerts, dropUser, follow, forAccount, showAlert]
	);

	// The server checks the password, then deletes the account and everything it owns, or nothing. Only the device's data is
	// left to clear.
	const deleteAccount = useCallback(
		(password: string) =>
			forAccount(async (id) => {
				const device = await readDevice();
				if (device.owner !== id) throw new OtherAccount();
				const unconfirmedBefore = unconfirmedDeletion.current;
				unconfirmedDeletion.current = id;
				try {
					await authApi.deleteAccount(password, id);
				} catch (error) {
					const status = isApiError(error) ? error.status : undefined;
					if (status !== undefined && status < 500 && status !== 401) {
						unconfirmedDeletion.current = unconfirmedBefore; // this try was refused
						throw error;
					}
					// No answer, a server error or no session: the account may be deleted all the same, by this try or an earlier
					// one, or be deleted in a moment. The session goes with it, but it can also just have expired, so the data is
					// for the user to clear.
					const failure = (message: string) => new Error(message, { cause: error });
					const session = await authApi.getSession().catch(() => undefined);
					if (session === undefined) throw failure(UNKNOWN_IF_DELETED);
					if (session?.id === id) throw failure(NOT_CONFIRMED);
					if (session) {
						await refresh();
						throw failure(MAYBE_DELETED_REPLACED);
					}
					dropUser(id);
					// Another tab may have cleared the device meanwhile
					const isStillHere = (await readDevice()).owner === id;
					throw failure(isStillHere ? `${MAYBE_DELETED} ${CLEAR_AGAIN}` : MAYBE_DELETED);
				}
				dropUser(id);
				await clearAfter(DELETED_NOT_CLEARED, id, device, "all");
				clearEndedAlerts();
				clearAlert(MAYBE_NEW_PASSWORD);
			}),
		[clearAlert, clearEndedAlerts, dropUser, forAccount, refresh]
	);

	const changePassword = useCallback<AuthValue["changePassword"]>(
		(passwords) =>
			forAccount(async (id) => {
				// The change starts a new session, which would outlive a log out under way
				if (running.current > 1) throw new Error(ACCOUNT_BUSY);
				isChangingPassword.current = true;
				try {
					await authApi.changePassword(passwords, id);
				} catch (error) {
					const status = isApiError(error) ? error.status : undefined;
					const failure = (message: string) => new Error(message, { cause: error });
					if (status === 401) {
						const isUnconfirmed = unconfirmedPassword.current === id;
						dropUser(id);
						throw failure(isUnconfirmed ? MAYBE_NEW_PASSWORD : SIGNED_OUT);
					}
					if (status !== undefined && status < 500) throw error;
					// No answer or a server error. A new password ends this session too, and its successor didn't arrive
					unconfirmedPassword.current = id;
					const session = await authApi.getSession().catch(() => undefined);
					if (session === undefined) throw failure(PASSWORD_UNKNOWN);
					if (session?.id === id) throw failure(PASSWORD_NOT_CONFIRMED);
					dropUser(id);
					throw failure(MAYBE_NEW_PASSWORD);
				} finally {
					isChangingPassword.current = false;
				}
				unconfirmedPassword.current = null;
				void syncNow(); // one that ran meanwhile was refused, which stops the next ones
			}),
		[dropUser, forAccount]
	);
	const signOutElsewhere = useCallback(
		() =>
			forAccount(async (id) => {
				try {
					await authApi.signOutElsewhere(id);
				} catch (error) {
					if (!isApiError(error)) throw new Error(NO_ANSWER, { cause: error });
					if (error.status !== 401) throw error;
					dropUser(id); // the session has ended meanwhile, on another device for example
					throw new Error(SIGNED_OUT, { cause: error });
				}
			}),
		[dropUser, forAccount]
	);

	const leaveGuest = useCallback(
		async (device: Device) => {
			// Guests can be offline for long, so without an answer it goes on
			const session = await briefly(authApi.getSession()).catch(() => undefined);
			// Not the session of a user who is logging in, in another tab: then the device isn't a guest's any more
			if (session && (await getMode()) === "guest")
				await authApi
					.signOut(session.id, AbortSignal.timeout(BRIEF_LOOKUP_MS))
					.catch((cause: unknown) => {
						// Another tab has logged in to another account since
						if (isApiError(cause) && cause.status === 409) throw new OtherAccount({ cause });
						throw new Error(STILL_SESSION, { cause });
					});
			setSessionUser(null); // the answer of a lookup that is still on its way comes too late
			try {
				await leaveGuestMode(device);
			} catch (error) {
				follow(); // another tab has changed the device
				throw error;
			}
		},
		[follow, setSessionUser]
	);

	const clearDevice = useCallback(
		async (device: Device) => {
			const agreed = await listPending();
			// A session that goes on would bring the data back on the next load, so not without an answer (as Log out, #36)
			const isKnown = await lookUpBriefly();
			if (userId() !== null) throw new Error(SIGNED_IN_AGAIN);
			if (!isKnown) throw new Error(SESSION_UNKNOWN);
			if ((await clearLocalData(device, agreed)) !== "cleared") throw new Error(DEVICE_CHANGED);
			clearSessionAlerts();
		},
		[clearSessionAlerts, lookUpBriefly, userId]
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
			continueAsGuest,
			leaveGuest,
			changePassword,
			signOutElsewhere,
			deleteAccount,
			clearDevice,
		}),
		[
			user,
			isLoading,
			userId,
			refresh,
			forAccount,
			signIn,
			signUp,
			signOut,
			continueAsGuest,
			leaveGuest,
			changePassword,
			signOutElsewhere,
			deleteAccount,
			clearDevice,
		]
	);
	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
	const value = useContext(AuthContext);
	if (!value) throw new Error("useAuth needs an AuthProvider");
	return value;
}
