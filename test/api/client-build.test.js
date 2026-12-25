// How the server serves the client build, with a small stand-in for client/dist.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { createApp } from "../../server/app.ts";
import { createLogger } from "../../server/logger.ts";

const PAGE = '<div id="root"></div>';
let dist;
let app;

beforeAll(() => {
	dist = mkdtempSync(path.join(tmpdir(), "protocool-dist-"));
	mkdirSync(path.join(dist, "assets"));
	writeFileSync(path.join(dist, "index.html"), PAGE);
	writeFileSync(path.join(dist, "manifest.webmanifest"), "{}");
	writeFileSync(path.join(dist, "sw.js"), "// service worker");
	writeFileSync(path.join(dist, "appearance.js"), "// theme");
	writeFileSync(path.join(dist, "assets", "index-abc123.js"), "// app");
	app = createApp({ logger: createLogger({ level: "silent" }), clientDist: dist });
});
afterAll(() => rmSync(dist, { recursive: true, force: true }));

describe("cache headers of the client build (ADR 0031)", () => {
	it("ADR 0031: a file in /assets is kept for a year, without asking again", async () => {
		const res = await request(app).get("/assets/index-abc123.js");
		expect(res.status).toBe(200);
		expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
	});

	it.each([
		"/",
		"/index.html",
		"/protocols/some-id",
		"/manifest.webmanifest",
		"/appearance.js",
		"/sw.js",
	])(
		"ADR 0031: %s is asked for again at each load, and answers 304 when it hasn't changed",
		async (url) => {
			const res = await request(app).get(url);
			expect(res.status).toBe(200);
			expect(res.headers["cache-control"]).toBe("no-cache");
			const again = await request(app).get(url).set("If-None-Match", res.headers.etag);
			expect(again.status).toBe(304);
			expect(again.headers["cache-control"]).toBe("no-cache");
		}
	);

	it("ADR 0031: a missing file in /assets is a 404 that isn't kept, and not the page", async () => {
		const res = await request(app).get("/assets/index-old.js");
		expect(res.status).toBe(404);
		expect(res.headers["cache-control"]).toBe("no-store");
		expect(res.text).not.toContain(PAGE);
	});

	it("ADR 0031: an error for a file that does exist in /assets isn't kept", async () => {
		const res = await request(app).get("/assets/index-abc123.js").set("Range", "bytes=99999-");
		expect(res.status).toBe(416);
		expect(res.headers["cache-control"]).toBe("no-store");
	});

	it("ADR 0031: a page address ignores a range, so an impossible one isn't a server fault", async () => {
		const res = await request(app).get("/protocols/some-id").set("Range", "bytes=99999-");
		expect(res.status).toBe(200);
		expect(res.text).toBe(PAGE);
	});
});

describe("compression in production (ADR 0031)", () => {
	const SCRIPT = `// ${"a script that is long enough to be compressed ".repeat(50)}`;

	it.each([
		["Brotli, for a browser that takes it", "gzip, deflate, br, zstd", "br"],
		["gzip, for one that doesn't", "gzip, deflate", "gzip"],
	])("ADR 0031: %s", async (_, accepted, encoding) => {
		vi.stubEnv("NODE_ENV", "production");
		onTestFinished(() => vi.unstubAllEnvs());
		writeFileSync(path.join(dist, "assets", "long-abc123.js"), SCRIPT);
		const production = createApp({
			logger: createLogger({ level: "silent" }),
			clientDist: dist,
		});
		const res = await request(production)
			.get("/assets/long-abc123.js")
			.set("Accept-Encoding", accepted)
			.buffer(true);
		expect(res.headers["content-encoding"]).toBe(encoding);
		expect(res.headers.vary).toContain("Accept-Encoding");
		// The test client undoes both
		expect(res.text ?? res.body.toString()).toBe(SCRIPT);
	});
});
