// Records the API traffic of a page so specs can assert on requests and wait for responses.
// - Responses (`entries`) carry a status; use them to check what the server answered.
// - Requests (`requests`) are recorded when sent, so absence checks also see calls still in flight. A request's body
//   is kept too: `pushed()` reads the changes the sync service sent in POST /api/sync.
export class ApiLog {
	constructor(page) {
		this.page = page;
		this.entries = []; // responses: { method, path, status }
		this.requests = []; // requests: { method, path, body }
		const apiPath = (url) => {
			const { pathname } = new URL(url);
			return pathname.startsWith("/api/") ? pathname : null;
		};
		page.on("request", (req) => {
			const path = apiPath(req.url());
			if (path) this.requests.push({ method: req.method(), path, body: req.postData() });
		});
		page.on("response", (res) => {
			const path = apiPath(res.url());
			if (path)
				this.entries.push({
					method: res.request().method(),
					path,
					status: res.status(),
					body: res.request().postData(),
				});
		});
	}

	/** A position in the response log; pass it as `after` to wait only for responses that come later. */
	mark() {
		return this.entries.length;
	}

	/**
	 * Resolves with the first matching response at or after position `after` (default: the start), waiting for it if
	 * needed, e.g. `waitFor("POST", "/api/sync", { after: api.mark() })` taken before the action.
	 */
	async waitFor(method, path, { after = 0, timeout = 10_000 } = {}) {
		const deadline = Date.now() + timeout;
		for (;;) {
			const found = this.entries.slice(after).find((e) => e.method === method && e.path === path);
			if (found) return found;
			if (Date.now() > deadline)
				throw new Error(`No ${method} ${path} seen. Saw: ${this.summary()}`);
			await this.page
				.waitForResponse((r) => new URL(r.url()).pathname === path, { timeout: 1000 })
				.catch(() => {});
		}
	}

	/**
	 * Resolves with the first POST /api/sync response whose request pushed a change matching `predicate`, waiting for it
	 * if needed. The sync service pushes on its own schedule (debounced after a write, plus syncs already queued), so
	 * "the next sync after an action" may not carry that action's change: wait for the one that does.
	 */
	async waitForPush(predicate, { timeout = 10_000 } = {}) {
		const deadline = Date.now() + timeout;
		const carries = (e) =>
			e.method === "POST" &&
			e.path === "/api/sync" &&
			e.body &&
			(JSON.parse(e.body).changes ?? []).some(predicate);
		for (;;) {
			const found = this.entries.find(carries);
			if (found) return found;
			if (Date.now() > deadline)
				throw new Error(`No POST /api/sync carried the change. Saw: ${this.summary()}`);
			await this.page
				.waitForResponse((r) => new URL(r.url()).pathname === "/api/sync", { timeout: 1000 })
				.catch(() => {});
		}
	}

	/** The latest matching response, or undefined. */
	last(method, path) {
		return this.entries.filter((e) => e.method === method && e.path === path).at(-1);
	}

	/** How many matching responses arrived. */
	count(method, path) {
		return this.entries.filter((e) => e.method === method && e.path === path).length;
	}

	/** How many matching requests were sent, answered or not. Use this for "no such call" checks. */
	requested(method, path) {
		return this.requests.filter((r) => r.method === method && r.path === path).length;
	}

	/** The requests sent to paths starting with `prefix`, as "METHOD /path" strings. */
	requestedPaths(prefix) {
		return this.requests
			.filter((r) => r.path.startsWith(prefix))
			.map((r) => `${r.method} ${r.path}`);
	}

	/** Every change sent to the server in POST /api/sync so far: { type, id, hlc, deleted, data? }. */
	pushed() {
		return this.requests
			.filter((r) => r.method === "POST" && r.path === "/api/sync" && r.body)
			.flatMap((r) => JSON.parse(r.body).changes ?? []);
	}

	summary() {
		return this.entries.map((e) => `${e.method} ${e.path} ${e.status}`).join(", ");
	}
}

// Follows the sync requests of the page's current document, to tell when a sync run has ended. A run pushes what is
// unsent and then pulls until nothing is left, so its last request carries no changes and is answered with `more: false`.
export class SyncWatch {
	constructor(page) {
		this.reset();
		page.on("request", (request) => {
			// A page load drops the old document's requests; a route change in the app loads nothing
			if (request.isNavigationRequest() && request.frame() === page.mainFrame()) this.reset();
			else if (new URL(request.url()).pathname === "/api/sync") {
				this.open.add(request);
				this.endedAt = null;
			}
		});
		page.on("requestfailed", (request) => this.open.delete(request));
		page.on("response", async (response) => {
			const request = response.request();
			if (!this.open.has(request)) return;
			const answer = response.ok() ? await response.json().catch(() => null) : null;
			// Gone meanwhile when the page was loaded again
			if (!this.open.delete(request) || this.open.size) return;
			const isLast = answer?.more === false && request.postDataJSON().changes.length === 0;
			this.endedAt = isLast ? answer.cursor : null;
		});
	}

	reset() {
		this.open = new Set();
		/** The cursor that the last run ended with; null before the first one ended, and during one. */
		this.endedAt = null;
	}
}
