// Tests the Docker image (CI's `image` job, on Linux): starts it against an in-memory MongoDB, runs scripts/smoke.mjs
// against it, and loads the page and its script. It checks that the server runs without root, that no local files or
// development packages got in, and that on SIGTERM it answers the request under way and exits.
//
// Usage: docker build -t protocool . && node scripts/image-smoke.mjs protocool [the version it was built with]
import { MongoClient } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const image = process.argv[2];
const version = process.argv[3];
assert(image, "Usage: node scripts/image-smoke.mjs <image> [<version>]");
const CONTAINER = "protocool-smoke";
const PORT = "8080"; // Cloud Run's default, not the server's own
const BASE_URL = `http://localhost:${PORT}`;
const APP_URL = "http://localhost:3000";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const env = Object.entries({
	PORT,
	APP_URL,
	BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
});

/** What the database is doing and waiting for, to find out why a request hangs (#356). */
async function printOperations() {
	const client = await new MongoClient(mongod.getUri()).connect();
	try {
		const operations = client
			.db("admin")
			.aggregate([
				{ $currentOp: { allUsers: true, idleSessions: true } },
				{ $match: { $or: [{ ns: /^smoke\./ }, { transaction: { $exists: true } }] } },
			]);
		console.error("MongoDB's operations:", JSON.stringify(await operations.toArray(), null, 2));
	} finally {
		await client.close();
	}
}

const mongod = await MongoMemoryReplSet.create({
	replSet: { count: 1, storageEngine: "wiredTiger" },
});
try {
	docker(
		"run",
		"--detach",
		`--name=${CONTAINER}`,
		"--network=host", // the database listens on this machine's 127.0.0.1
		...env.map(([name, value]) => `--env=${name}=${value}`),
		`--env=MONGO_URI=${mongod.getUri("unused")}`,
		"--env=MONGO_DB_NAME=smoke",
		image
	);

	const isHealthy = () =>
		fetch(`${BASE_URL}/api/health`).then(
			(res) => res.ok,
			() => false
		);
	for (let tries = 0; !(await isHealthy()); tries++) {
		assert(tries < 60, "The server isn't healthy after 30 seconds");
		await sleep(500);
	}

	execFileSync(process.execPath, ["scripts/smoke.mjs"], {
		env: { ...process.env, BASE_URL, APP_URL },
		stdio: "inherit",
		// A request that hangs (#356) would take 300 seconds to fail. MongoDB ends a transaction after 60, and then
		// `printOperations` couldn't show it any more.
		timeout: 45_000,
	});

	// Previews rely on it to stay out of each other's data
	const client = await new MongoClient(mongod.getUri()).connect();
	const { databases } = await client.db().admin().listDatabases({ nameOnly: true });
	await client.close();
	const names = databases.map(({ name }) => name);
	assert(names.includes("smoke") && !names.includes("unused"), "MONGO_DB_NAME isn't used");

	const page = await (await fetch(`${BASE_URL}/tracker`)).text();
	const script = /<script type="module"[^>]* src="([^"]+)"/.exec(page)?.[1];
	assert(script, "The page has no script");
	// A missing file would answer 200 with the page
	const response = await fetch(BASE_URL + script);
	const { status, headers } = response;
	assert.equal(status, 200);
	assert.match(headers.get("content-type"), /javascript/);
	// Only in this file: a library's could have the same number
	const code = await response.text();
	assert(
		!version || ['"', "'", "`"].some((quote) => code.includes(quote + version + quote)),
		`The app doesn't have the version ${version}`
	);

	assert.notEqual(docker("exec", CONTAINER, "id", "-u"), "0", "The server runs as root");
	const isLocal = ["-name", "*.env*", "-o", "-name", "*.local*", "-o", "-name", "*.log"];
	const local = docker(
		"exec",
		CONTAINER,
		"find",
		"/app",
		"-name",
		"node_modules",
		"-prune",
		"-o",
		"(",
		...isLocal,
		")",
		"-print"
	);
	assert.equal(local, "", "Local files are in the image");
	const packages = docker("exec", CONTAINER, "ls", "/app/node_modules").split("\n");
	assert(packages.includes("express"));
	for (const name of ["vitest", "vite", "typescript", "mongodb-memory-server"])
		assert(!packages.includes(name), `${name} is in the image`);

	// Stop it while a request is half sent
	const body = JSON.stringify({ protocol: {}, allowRepublish: true });
	const answered = Promise.withResolvers();
	// It can fail before it is awaited below, which would end this script without the cleanup
	answered.promise.catch(() => {});
	const publish = request(
		`${BASE_URL}/api/library`,
		{
			method: "POST",
			headers: {
				origin: APP_URL,
				"content-type": "application/json",
				"content-length": body.length,
			},
		},
		(res) => answered.resolve(res.resume().statusCode)
	);
	publish.on("error", answered.reject);
	publish.write(body.slice(0, 5));
	await sleep(500);
	const stopped = promisify(execFile)("docker", ["stop", "-t", "10", CONTAINER]);
	for (let tries = 0; !docker("logs", CONTAINER).includes("Stopping"); tries++) {
		assert(tries < 25, "The server didn't notice SIGTERM within 5 seconds");
		await sleep(200);
	}
	publish.end(body.slice(5));
	assert.equal(await answered.promise, 401, "The request under way got no answer");
	await stopped;
	const exitCode = docker("inspect", "--format={{.State.ExitCode}}", CONTAINER);
	assert.equal(exitCode, "0", "The server didn't stop by itself on SIGTERM");

	const bytes = Number(docker("image", "inspect", "--format={{.Size}}", image));
	console.log(`IMAGE SMOKE PASSED (${Math.round(bytes / 1e6)} MB)`);
} catch (error) {
	try {
		console.error(docker("logs", CONTAINER));
	} catch {
		// It never started
	}
	await printOperations().catch(() => {});
	throw error;
} finally {
	try {
		docker("rm", "--force", CONTAINER);
	} catch {
		// It never started
	}
	await mongod.stop();
}
