import { ApiError, call, isApiError } from "@/api/call";
import { ACCOUNT_HEADER, endpoint, endpoints, sync } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const stub = (response) => {
	const fn = vi.fn(() => Promise.resolve(response));
	vi.stubGlobal("fetch", fn);
	return fn;
};

// The contract has no endpoint with a path parameter now, so these tests declare one.
const deleteThing = endpoint({
	method: "DELETE",
	path: "/api/things/:id",
	auth: "required",
	request: { params: z.object({ id: z.string() }) },
	response: { status: 200, body: null },
});

afterEach(() => vi.unstubAllGlobals());

describe("call", () => {
	it("encodes path params", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(deleteThing, { account: "u1", params: { id: "a/b c" } });
		expect(fn.mock.calls[0][0]).toBe("/api/things/a%2Fb%20c");
		expect(fn.mock.calls[0][1].method).toBe("DELETE");
	});

	it.each(["", ".", ".."])(
		"refuses the path param %j, which would collapse the URL to another endpoint",
		async (id) => {
			const fn = stub(new Response(null, { status: 200 }));
			await expect(call(deleteThing, { account: "u1", params: { id } })).rejects.toThrow(
				/Invalid path parameter "id"/
			);
			expect(fn).not.toHaveBeenCalled();
		}
	);

	it("throws when a path param is missing", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await expect(call(deleteThing, { account: "u1" })).rejects.toThrow(
			/Missing path parameter "id"/
		);
		expect(fn).not.toHaveBeenCalled();
	});

	it("sends a JSON body with the content-type header and same-origin credentials", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(sync, { account: "u1", body: { cursor: 0, changes: [] } });
		const [url, init] = fn.mock.calls[0];
		expect(url).toBe("/api/sync");
		expect(init.method).toBe("POST");
		expect(init.headers["Content-Type"]).toBe("application/json");
		expect(JSON.parse(init.body)).toEqual({ cursor: 0, changes: [] });
		expect(init.credentials).toBe("same-origin");
	});

	it("sends no content-type or body when there is none", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(endpoints.health);
		const init = fn.mock.calls[0][1];
		expect(init.body).toBeUndefined();
		expect(init.headers["Content-Type"]).toBeUndefined();
	});

	it("sends no x-auth-token: the session is a cookie", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(deleteThing, { account: "u1", params: { id: "1" }, token: "tok" });
		expect(fn.mock.calls[0][1].headers["x-auth-token"]).toBeUndefined();
	});

	it("#222: names the account a request is meant for, and none on a public endpoint", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(sync, { account: "u1", body: { cursor: 0, changes: [] } });
		await call(endpoints.health);
		expect(fn.mock.calls[0][1].headers[ACCOUNT_HEADER]).toBe("u1");
		expect(fn.mock.calls[1][1].headers[ACCOUNT_HEADER]).toBeUndefined();
	});

	it("appends a query string when one is given", async () => {
		const fn = stub(new Response(null, { status: 200 }));
		await call(endpoints.health, { query: { a: "1 2", b: "x" } });
		expect(fn.mock.calls[0][0]).toBe("/api/health?a=1+2&b=x");
	});

	it("returns undefined for 204", async () => {
		stub(new Response(null, { status: 204 }));
		expect(await call(sync, { account: "u1", body: { cursor: 0, changes: [] } })).toBeUndefined();
	});

	it("returns undefined for an empty 200", async () => {
		stub(new Response("", { status: 200 }));
		expect(await call(endpoints.health)).toBeUndefined();
	});

	it("returns the parsed JSON of a 200", async () => {
		stub(Response.json({ status: "ok" }));
		expect(await call(endpoints.health)).toEqual({ status: "ok" });
	});

	it("throws an ApiError with status, body and message for a 4xx with an ErrorBody", async () => {
		const body = { error: { code: "unauthorized", message: "Sign in first" } };
		stub(Response.json(body, { status: 401 }));
		const err = await call(endpoints.health).catch((e) => e);
		expect(err).toBeInstanceOf(ApiError);
		expect(isApiError(err)).toBe(true);
		expect(err.status).toBe(401);
		expect(err.body).toEqual(body);
		expect(err.message).toBe("Sign in first");
	});

	it("throws an ApiError with the generic message for a non-JSON error body", async () => {
		stub(new Response("<html>Bad gateway</html>", { status: 502 }));
		const err = await call(endpoints.health).catch((e) => e);
		expect(isApiError(err)).toBe(true);
		expect(err.status).toBe(502);
		expect(err.body).toBeUndefined();
		expect(err.message).toBe("Request failed with status 502");
	});

	it("ADR 0034: says in plain words that there was no answer, but passes an abort on", async () => {
		for (const cause of [
			new TypeError("Failed to fetch"),
			new DOMException("signal timed out", "TimeoutError"), // #423
		]) {
			vi.stubGlobal(
				"fetch",
				vi.fn(() => Promise.reject(cause))
			);
			const err = await call(endpoints.health).catch((e) => e);
			expect(err.message).toBe("Can't reach the server. Check your connection and try again.");
			expect(err.cause).toBe(cause);
			expect(isApiError(err)).toBe(false);
		}

		const aborted = new DOMException("Aborted", "AbortError");
		vi.stubGlobal(
			"fetch",
			vi.fn(() => Promise.reject(aborted))
		);
		expect(await call(endpoints.health).catch((e) => e)).toBe(aborted);
	});
});
