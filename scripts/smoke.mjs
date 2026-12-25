// Smoke test for a running API: sign up and in (Better Auth, cookie session), push a protocol and an entry through
// POST /api/sync and pull them back, publish the protocol to the library, list it, update it and unpublish it, sign out (the session must stop
// working), then sign in again and delete the account with its password (the server removes its data with it, the
// published copy included). Plain Node (global fetch), no dependencies.
//
// Usage: start the server (`npm run dev` or `npm start`), then run `node scripts/smoke.mjs`.
// Set BASE_URL to test another server (default http://localhost:5000), and APP_URL if the server's differs from
// http://localhost:3000 (the Origin the server accepts).

const BASE_URL = (process.env.BASE_URL || "http://localhost:5000").replace(/\/$/, "");
// Unsafe methods need an Origin equal to the server's APP_URL (CSRF check); a browser sends it, fetch doesn't.
const ORIGIN = process.env.APP_URL || "http://localhost:3000";
// Better Auth limits sign-up and sign-in per client IP (3 per 10 s). The server trusts one proxy hop and reads the IP
// from X-Forwarded-For, so every run announces its own made-up address and repeated runs don't trip the limit.
const CLIENT_IP = `10.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
const stamp = Date.now();
const user = {
	name: "Smoke Test",
	email: `smoke-${stamp}@example.test`,
	password: `smoke-${stamp}-pw`,
};

// A hybrid logical clock stamp: 15-digit wall time, 5-digit counter, 16-hex node (shared/src/hlc.ts).
const NODE = "00000000000005e0";
const hlc = (counter) =>
	`${String(Date.now()).padStart(15, "0")}:${String(counter).padStart(5, "0")}:${NODE}`;
const protocolId = crypto.randomUUID();
const targetId = crypto.randomUUID();
const hiddenTargetId = crypto.randomUUID();
const protocolData = {
	name: `Smoke ${stamp}`,
	description: "Made by scripts/smoke.mjs",
	targets: [
		{
			id: targetId,
			name: "Arms",
			description: "",
			icon: "arms",
			levels: [{ id: "l1", label: "Light", intensity: 3, recovery: 1 }],
			metrics: [{ id: "reps", label: "Reps", type: "number", default: 10 }],
		},
		// A hidden target is synced but not published (P-31).
		{
			id: hiddenTargetId,
			name: "Legs",
			icon: "legs",
			hidden: true,
			levels: [{ id: "l1", label: "Light", intensity: 2, recovery: 1 }],
			metrics: [],
		},
	],
	sources: [],
};
const logId = `2026-01-01:${targetId}`;
const changes = [
	{ type: "protocol", id: protocolId, hlc: hlc(0), deleted: false, data: protocolData },
	{
		type: "entry",
		id: logId,
		hlc: hlc(1),
		deleted: false,
		data: {
			date: "2026-01-01",
			targetId,
			details: [{ values: { reps: 12 }, done: true }],
			level: { levelId: "l1", intensity: 3, recovery: 1, done: true },
		},
	},
];

// The session cookie ("name=value"), kept from the last response that set one and sent on every request.
let cookie = null;
// The signed-in user's id: every request that acts on the account names it (ACCOUNT_HEADER in shared/src/contract.ts).
let accountId = null;
let signedUp = false;

// expected: one status code or an array of allowed codes.
async function call(method, path, body, expected) {
	const headers = {
		"Content-Type": "application/json",
		Origin: ORIGIN,
		"X-Forwarded-For": CLIENT_IP,
	};
	if (cookie) headers.Cookie = cookie;
	if (accountId) headers["x-protocool-account"] = accountId;
	const res = await fetch(BASE_URL + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	// Kept as a browser would: the last Set-Cookie per name wins and Max-Age=0 removes it (a retried sign-up
	// transaction can set the session cookie twice, #126).
	const setCookies = res.headers.getSetCookie();
	if (setCookies.length) {
		const jar = new Map(
			(cookie ?? "")
				.split("; ")
				.filter(Boolean)
				.map((p) => [p.slice(0, p.indexOf("=")), p])
		);
		for (const c of setCookies) {
			const [pair] = c.split(";");
			const name = pair.slice(0, pair.indexOf("="));
			if (/Max-Age=0(;|$)/i.test(c)) jar.delete(name);
			else jar.set(name, pair);
		}
		cookie = jar.size ? [...jar.values()].join("; ") : null;
	}
	const text = await res.text();
	const allowed = [].concat(expected);
	if (!allowed.includes(res.status)) {
		throw new Error(
			`${method} ${path}: expected ${allowed.join(" or ")}, got ${res.status} ${text.slice(0, 200)}`
		);
	}
	return text ? JSON.parse(text) : null;
}

async function step(name, fn) {
	const result = await fn();
	console.log(`ok   ${name}`);
	return result;
}

async function cleanup() {
	// Without a session (sign-up failed or was refused) there is nothing to remove; with one, even a failed sign-in
	// leaves the sign-up's cookie, so the user is removed in both cases. After a sign-out, sign in again first.
	if (!signedUp) return;
	try {
		const signIn = () =>
			call("POST", "/api/auth/sign-in/email", { email: user.email, password: user.password }, 200);
		if (!cookie) await signIn();
		// A cookie that's no longer valid gets a 401: sign in once and try again.
		const deleted = await call(
			"POST",
			"/api/auth/delete-user",
			{ password: user.password },
			[200, 401]
		);
		if (deleted === null || deleted?.success === undefined) {
			await signIn();
			await call("POST", "/api/auth/delete-user", { password: user.password }, 200);
		}
		console.log("ok   cleanup (account deleted with its data)");
	} catch (e) {
		console.error(`WARN cleanup failed, remove ${user.email} by hand: ${e.message}`);
	}
}

let failed = false;
try {
	// Reachability only.
	await step("GET /api/health", () => call("GET", "/api/health", undefined, 200));

	const created = await step("sign up", () => call("POST", "/api/auth/sign-up/email", user, 200));
	accountId = created.user.id;
	signedUp = true;
	if (!cookie) throw new Error("sign up: no session cookie set");

	cookie = null;
	await step("sign in", () =>
		call("POST", "/api/auth/sign-in/email", { email: user.email, password: user.password }, 200)
	);
	if (!cookie) throw new Error("sign in: no session cookie set");

	const pushed = await step("POST /api/sync (push a protocol and an entry)", () =>
		call("POST", "/api/sync", { cursor: 0, changes }, 200)
	);
	if (pushed.more) throw new Error("sync: more pages after a 2-change push");

	const pulled = await step("POST /api/sync (pull from cursor 0)", () =>
		call("POST", "/api/sync", { cursor: 0, changes: [] }, 200)
	);
	const protocol = pulled.changes.find((c) => c.type === "protocol" && c.id === protocolId);
	const entry = pulled.changes.find((c) => c.type === "entry" && c.id === logId);
	if (!protocol || protocol.data?.name !== protocolData.name)
		throw new Error("sync: protocol not pulled back intact");
	if (!entry || entry.data?.level?.intensity !== 3 || entry.data?.details?.[0]?.values?.reps !== 12)
		throw new Error("sync: entry not pulled back intact");
	console.log("ok   sync returned the protocol and the entry");

	const published = await step("POST /api/library (publish)", () =>
		call("POST", "/api/library", { protocol: protocolData, protocolId, allowRepublish: true }, 201)
	);
	const library = await step("GET /api/library", () => call("GET", "/api/library", undefined, 200));
	const listed = library.find((p) => p.id === published.id);
	if (!listed || listed.name !== protocolData.name)
		throw new Error("library: the published protocol is not listed");
	if (
		listed.targets.length !== 1 ||
		listed.targets[0].id !== targetId ||
		listed.allowRepublish !== true
	)
		throw new Error(
			"library: the published copy should hold only the visible target, and allowRepublish"
		);
	console.log("ok   library lists the published protocol, without its hidden target");

	const summaries = await step("GET /api/library/summaries", () =>
		call("GET", "/api/library/summaries", undefined, 200)
	);
	if (!summaries.some((p) => p.id === published.id && p.targets.length === 1))
		throw new Error("library: the published protocol is not in the summaries");
	const whole = await step("GET /api/library/:id", () =>
		call("GET", `/api/library/${published.id}`, undefined, 200)
	);
	if (whole.name !== protocolData.name) throw new Error("library: not the published protocol");

	const updated = await step("POST /api/library (update)", () =>
		call("POST", "/api/library", { protocol: protocolData, protocolId, allowRepublish: false }, 201)
	);
	const own = await step("GET /api/library/mine", () =>
		call("GET", "/api/library/mine", undefined, 200)
	);
	if (own.published.length !== 1 || own.published[0].id !== updated.id)
		throw new Error("library: the update should replace the published copy");
	await step("DELETE /api/library/:id (unpublish)", () =>
		call("DELETE", `/api/library/${updated.id}`, undefined, 204)
	);
	// For the deletion of the account to take with it
	await step("POST /api/library (publish again)", () =>
		call("POST", "/api/library", { protocol: protocolData, protocolId, allowRepublish: true }, 201)
	);

	const session = await step("get session", () =>
		call("GET", "/api/auth/get-session", undefined, 200)
	);
	if (session?.user?.email !== user.email)
		throw new Error(`get session: expected ${user.email}, got ${session?.user?.email}`);

	await step("sign out", () => call("POST", "/api/auth/sign-out", {}, 200));
	cookie = null; // the browser drops the cleared cookie
	await step("sync without a session is refused", () =>
		call("POST", "/api/sync", { cursor: 0, changes: [] }, 401)
	);
} catch (e) {
	failed = true;
	console.error(`FAIL ${e.message}`);
} finally {
	await cleanup();
}

console.log(failed ? "SMOKE FAILED" : "SMOKE PASSED");
process.exit(failed ? 1 : 0);
