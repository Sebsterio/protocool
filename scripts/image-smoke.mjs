// Tests the Docker image (CI's `image` job, on Linux): starts it against an in-memory MongoDB, runs scripts/smoke.mjs
// against it, asks for the page, and checks that it runs without root, holds no .env and stops cleanly.
//
// Usage: docker build -t protocool . && node scripts/image-smoke.mjs protocool
import { MongoMemoryReplSet } from "mongodb-memory-server";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const image = process.argv[2];
assert(image, "Usage: node scripts/image-smoke.mjs <image>");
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
		`--env=MONGO_URI=${mongod.getUri("smoke")}`,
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
	});

	const page = await fetch(`${BASE_URL}/tracker`);
	assert.equal(page.status, 200);
	assert.match(await page.text(), /<div id="root">/);

	assert.notEqual(docker("exec", CONTAINER, "id", "-u"), "0", "The server runs as root");
	const secrets = docker(
		"exec",
		CONTAINER,
		"find",
		"/app",
		"-name",
		".env*",
		"-not",
		"-path",
		"*/node_modules/*"
	);
	assert.equal(secrets, "", "The image holds an .env file");

	docker("stop", "-t", "10", CONTAINER);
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
	throw error;
} finally {
	try {
		docker("rm", "--force", CONTAINER);
	} catch {
		// It never started
	}
	await mongod.stop();
}
