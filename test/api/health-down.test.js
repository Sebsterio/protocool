// GET /api/health with no database connection: this file never calls useDatabase(), and Vitest gives each test file its
// own module instance, so no other file's connection is touched.
import pino from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../../server/app.ts";

import { api, mongoose } from "./helpers.js";

describe("GET /api/health without a database", () => {
	it("503 { error: unavailable } while Mongoose is not connected", async () => {
		expect(mongoose.connection.readyState).toBe(0);
		const res = await api().get("/api/health");
		expect(res.status).toBe(503);
		expect(res.body).toEqual({ error: { code: "unavailable", message: "Database unavailable" } });
	});

	it("#423: isn't logged as an error while the server still starts", async () => {
		const levels = [];
		const logger = pino({}, { write: (line) => levels.push(JSON.parse(line).level) });
		await request(createApp({ logger })).get("/api/health").expect(503);
		expect(levels).toEqual([pino.levels.values.info]);
	});
});
