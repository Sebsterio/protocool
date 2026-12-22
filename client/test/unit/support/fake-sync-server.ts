// POST /api/sync on MSW with scripted answers: the test says what the server returns, request by request, and checks
// what the client sent. The fake knows none of the server's rules (which change wins, which page comes next): those are
// tested against the real server in test/api/sync.test.js.
//
//   const fake = fakeSyncServer();            // call at the top of a test file
//   fake.push(0, storedFrom(1))               the next request carries changes and cursor 0, and gets this answer
//   fake.pull(1, page([change], 2))           the next one carries no changes and cursor 1, and gets this answer
//   fake.nothingNewAfter(2)                   when no scripted request is left: any number of pulls from cursor 2
//   fake.requests, pushes(), sizes            the request bodies so far, those with changes, and their UTF-8 sizes
//   fake.accounts                             the account each request named (#222)
//
// The test fails when a request isn't the scripted one (push or pull, and its cursor), when two requests are open at
// once, when a scripted request never came, and when a request or an answer breaks the shared contract.
import { ACCOUNT_HEADER, SyncRequest, SyncResponse } from "@app/shared";
import type { ErrorBody, PulledChange } from "@app/shared";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";

/**
 * A failure: a status with an error body (a string is a body that isn't the API's), a connection that breaks, or a
 * request that stays open until the client aborts it.
 */
export type Failure =
	{ status: 400 | 401 | 409 | 500; body: ErrorBody | string } | "network error" | "no answer";
/** A pull accepts and ignores nothing. */
type Page = SyncResponse & { accepted: []; ignored: [] };
/** A function runs while the request is open: it can hold the answer back, or write to the database first. */
type Scripted<T> = T | Failure | ((request: SyncRequest) => T | Failure | Promise<T | Failure>);

interface Step {
	kind: "push" | "pull";
	cursor: number;
	answer: Scripted<SyncResponse>;
}

/** An answer with these changes and no more pages after `cursor`, unless `more`. */
export const page = (changes: PulledChange[], cursor: number, more = false): Page => ({
	accepted: [],
	ignored: [],
	changes,
	cursor,
	more,
});

/** The answer to a push of which every change was stored: they come back with the revisions from `firstRev` on. */
export const storedFrom =
	(firstRev: number) =>
	({ changes }: SyncRequest): SyncResponse => ({
		accepted: changes.map(({ type, id, hlc }) => ({ type, id, hlc })),
		ignored: [],
		changes: changes.map((change, i) => ({ ...change, rev: firstRev + i })),
		cursor: firstRev + changes.length - 1,
		more: false,
	});

const describeStep = ({ kind, cursor }: Pick<Step, "kind" | "cursor">) =>
	`a ${kind} from cursor ${cursor}`;

export class FakeSyncServer {
	requests: SyncRequest[] = [];
	sizes: number[] = [];
	accounts: (string | null)[] = [];
	private steps: Step[] = [];
	private idleCursor: number | undefined;
	private open = 0;
	private problems: string[] = [];

	reset(): void {
		this.requests = [];
		this.sizes = [];
		this.accounts = [];
		this.steps = [];
		this.idleCursor = undefined;
		this.open = 0;
		this.problems = [];
	}

	push(cursor: number, answer: Scripted<SyncResponse>): void {
		this.steps.push({ kind: "push", cursor, answer });
	}

	pull(cursor: number, answer: Scripted<Page>): void {
		this.steps.push({ kind: "pull", cursor, answer });
	}

	nothingNewAfter(cursor: number): void {
		this.idleCursor = cursor;
	}

	pushes(): SyncRequest[] {
		return this.requests.filter((r) => r.changes.length > 0);
	}

	/** Fails the test when the requests weren't the scripted ones. Soft: a throw in `afterEach` would skip other hooks. */
	verify(): void {
		const missing = this.steps.map((step) => `never requested: ${describeStep(step)}`);
		expect.soft([...this.problems, ...missing], "fake /api/sync").toEqual([]);
	}

	handle = async ({ request }: { request: Request }): Promise<Response> => {
		this.open++;
		try {
			if (this.open > 1) this.problems.push("two requests open at once");
			this.accounts.push(request.headers.get(ACCOUNT_HEADER));
			return await this.answer(await request.text(), request.signal);
		} catch (error) {
			this.problems.push(String(error));
			return new HttpResponse(null, { status: 500 });
		} finally {
			this.open--;
		}
	};

	private async answer(text: string, signal: AbortSignal): Promise<Response> {
		const body = SyncRequest.parse(JSON.parse(text));
		this.requests.push(body);
		this.sizes.push(new TextEncoder().encode(text).length);

		const answer = this.next(body);
		const result = typeof answer === "function" ? await answer(body) : answer;
		if (result === "no answer")
			await new Promise((resolve) => signal.addEventListener("abort", resolve));
		if (result === "no answer" || result === "network error") return HttpResponse.error();
		if ("status" in result) {
			const { body: failure, status } = result;
			return typeof failure === "string"
				? HttpResponse.text(failure, { status })
				: HttpResponse.json(failure, { status });
		}
		return HttpResponse.json(SyncResponse.parse(result));
	}

	private next({ cursor, changes }: SyncRequest): Scripted<SyncResponse> {
		const kind = changes.length > 0 ? "push" : "pull";
		const step = this.steps.shift();
		if (step?.kind === kind && step.cursor === cursor) return step.answer;
		if (!step && kind === "pull" && cursor === this.idleCursor) return page([], cursor);
		const expected = step ? describeStep(step) : "no request";
		throw new Error(`got ${describeStep({ kind, cursor })}, expected ${expected}`);
	}
}

/** A fake whose script is checked after every test. The test file routes `fake.handle` on its own MSW server. */
export function scriptedSync(): FakeSyncServer {
	const fake = new FakeSyncServer();
	beforeEach(() => fake.reset());
	afterEach(() => fake.verify());
	return fake;
}

/** The same, on an MSW server of its own. */
export function fakeSyncServer(): FakeSyncServer {
	const fake = scriptedSync();
	const msw = setupServer(http.post("*/api/sync", fake.handle));
	beforeAll(() => msw.listen({ onUnhandledFrame: "error" }));
	afterAll(() => msw.close());
	return fake;
}
