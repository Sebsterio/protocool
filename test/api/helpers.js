// Shared helpers for the API characterization tests.
//
// This is the only file that knows how the app is built (createApp in server/app.ts). If M4 changes the
// server framework, change `api()` here and the tests stay as they are.
//
// The app and the tests both import Mongoose through the same module, so they share one Mongoose instance.
import { ACCOUNT_HEADER } from "@app/shared";
import mongoose from "mongoose";
import { METHODS as HTTP_METHODS } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, inject, it } from "vitest";

import { createApp } from "../../server/app.ts";
import { forgetFirstPages } from "../../server/routes/library.ts";
import { forgetSwitches } from "../../server/switches.ts";

import { cookieHeader } from "./cookies.js";

/** The app under test, one per test file. */
export const app = createApp();
export { mongoose };

/** The app's origin (vitest.config.mjs sets APP_URL for the api project): the Origin every request sends. */
export const APP_URL = process.env.APP_URL ?? "";
export const ORIGIN = new URL(APP_URL).origin;

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

/**
 * A supertest object for the app. Every request carries `Origin: ORIGIN`, as a browser's does (the server refuses
 * unsafe methods without it). A test that needs another or no Origin can `.set("Origin", ...)` over it or `.unset("Origin")`.
 */
export const api = () => {
	const agent = request(app);
	return new Proxy(agent, {
		get(target, prop) {
			if (METHODS.includes(prop)) return (...args) => target[prop](...args).set("Origin", ORIGIN);
			return Reflect.get(target, prop);
		},
	});
};

/**
 * The app's routes as "METHOD /path" strings, for the route inventory (routes.test.js). Reads the Express 5 router's
 * internals: `app.router.stack` layers (route() mounts each route on the app itself), where a mounted router, if there is one, keeps its mount path in `layer.rawPath`.
 */
export function listRoutes() {
	const routes = [];
	const add = (route, base) => {
		// A route mounted on several paths at once (Better Auth's) lists each of them.
		for (const one of [route.path].flat()) {
			const path = one === "/" ? base : base + one;
			const methods = Object.keys(route.methods);
			// app.all() (Better Auth's mount) registers every HTTP method: list it as one "ALL" entry.
			if (methods.length >= HTTP_METHODS.length) routes.push(`ALL ${path}`);
			else for (const method of methods) routes.push(`${method.toUpperCase()} ${path}`);
		}
	};
	for (const layer of app.router.stack) {
		if (layer.route) add(layer.route, "");
		else if (layer.handle?.stack) {
			for (const sub of layer.handle.stack) if (sub.route) add(sub.route, layer.rawPath);
		}
	}
	return routes;
}

/**
 * Connects Mongoose to a database of its own for this test file, and empties every collection before each test.
 * Call once at the top level of a test file.
 */
export function useDatabase() {
	beforeAll(async () => {
		const dbName = `api-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
		// Mongoose takes a connection for dead when Date.now() is two heartbeats past the last one. A test that moves
		// Date.now ahead would then wait up to 10 s for the next heartbeat, or fail (#423): so none is expected. Enough for a
		// move of up to two hours
		await mongoose.connect(inject("mongoUri"), {
			dbName,
			heartbeatFrequencyMS: 3_600_000,
			monitorCommands: true,
		});
	});
	beforeEach(async () => {
		const collections = await mongoose.connection.db.collections();
		await Promise.all(collections.map((c) => c.deleteMany({})));
		forgetFirstPages();
		forgetSwitches();
	});
	afterAll(async () => {
		await mongoose.connection.dropDatabase();
		await mongoose.disconnect();
	});
}

let userCount = 0;
let ipCount = 0;

/**
 * A client IP no other request in this run has used. Better Auth rate limits sign-up and sign-in per client IP (3 per
 * 10 s), and the app reads the IP from the last X-Forwarded-For hop (it trusts 1 proxy hop by default), so a test gives
 * each registration, or each rate-limit scenario, its own.
 */
export function uniqueIp() {
	ipCount += 1;
	return `10.${(ipCount >> 16) & 255}.${(ipCount >> 8) & 255}.${ipCount & 255}`;
}

export { cookieHeader };

/**
 * Registers a new user through Better Auth (POST /api/auth/sign-up/email) and returns
 * `{ id, name, email, password, token }`, where `token` is the session cookie to send as the `Cookie` header (what
 * `authed` does).
 */
export async function registerUser(overrides = {}) {
	userCount += 1;
	const user = {
		name: `User ${userCount}`,
		email: `user${userCount}-${Date.now()}@example.test`,
		password: `password-${userCount}`,
		...overrides,
	};
	const res = await api()
		.post("/api/auth/sign-up/email")
		.set("X-Forwarded-For", uniqueIp())
		.send(user);
	if (res.status !== 200)
		throw new Error(`registerUser: ${res.status} ${JSON.stringify(res.body)}`);
	const token = cookieHeader(res);
	accountOf.set(token, res.body.user.id);
	return { ...user, id: res.body.user.id, token };
}

/** The user id of each session cookie that `registerUser` returned. */
const accountOf = new Map();

/**
 * A request carrying the session cookie `token`, e.g. `authed("post", "/api/sync", user.token).send({})`. Like the
 * client, it names the account it is meant for (ACCOUNT_HEADER, #222): the token's own user, unless `account` says
 * otherwise (null: no header).
 */
export function authed(method, path, token, account = accountOf.get(token)) {
	const req = api()[method](path).set("Cookie", token);
	return account ? req.set(ACCOUNT_HEADER, account) : req;
}

/** Registers the two session cases (no cookie, forged cookie) for a private endpoint. Call inside its `describe`. */
export function authGuardTests(method, path) {
	it("without a session cookie: 401 Not signed in", async () => {
		const res = await api()[method](path).send({});
		expect(res.status).toBe(401);
		expect(res.body).toEqual({ error: { code: "unauthorized", message: "Not signed in" } });
	});
	it("with a forged session cookie: 401 Not signed in", async () => {
		const res = await authed(method, path, "better-auth.session_token=forged.value").send({});
		expect(res.status).toBe(401);
		expect(res.body).toEqual({ error: { code: "unauthorized", message: "Not signed in" } });
	});
}
