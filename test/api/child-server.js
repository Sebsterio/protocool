// Runs the real server/server.ts in a child process, the way production does (crash.test.js, auth.test.js).
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, inject } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

function freePort() {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});
}

let child;

/**
 * Starts `node server/server.ts` against its own database and resolves once it has listened and connected. Call
 * `useChildServer()` once in the test file: it stops the child after each test.
 * `env` adds to (and overrides) the environment: BETTER_AUTH_SECRET and APP_URL come from vitest.config.mjs.
 * `waitForDatabase: false` resolves once it listens, for a server whose database can't be reached.
 * `output()` is what it has logged so far.
 */
export async function startServer({ database, env = {}, waitForDatabase = true }) {
	const port = await freePort();
	// The URI carries the replica set name as a query (mongodb://host:port/?replicaSet=...); put the database in the path.
	const mongoUri = inject("mongoUri").replace(/\/?(\?|$)/, `/${database}$1`);
	let output = "";
	// Vitest sets TEST and VITEST for its own process: leave them out, or Better Auth thinks it runs in a test.
	const { TEST: _test, VITEST: _vitest, ...inherited } = process.env;
	child = spawn(process.execPath, ["server/server.ts"], {
		cwd: root,
		// LOG_LEVEL info: the startup lines below are pino log lines (the API project sets it to silent).
		env: {
			...inherited,
			MONGO_URI: mongoUri,
			PORT: String(port),
			NODE_ENV: "test",
			LOG_LEVEL: "info",
			...env,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	// "close", not "exit": only then has all of its output arrived
	const exited = new Promise((resolve) =>
		child.once("close", (code, signal) => resolve({ code, signal }))
	);
	child.stdout.on("data", (d) => (output += d));
	child.stderr.on("data", (d) => (output += d));

	const ready = new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`server did not start. Output:\n${output}`)),
			30_000
		);
		const check = setInterval(() => {
			if (
				output.includes("Server started") &&
				(!waitForDatabase || output.includes("MongoDB connected"))
			) {
				clearTimeout(timer);
				clearInterval(check);
				resolve();
			}
		}, 50);
		exited.then(() => {
			clearTimeout(timer);
			clearInterval(check);
			reject(new Error(`server exited early. Output:\n${output}`));
		});
	});
	await ready;
	return { base: `http://127.0.0.1:${port}`, exited, output: () => output };
}

/** Stops the child server after each test. Call once at the top level of a test file that uses startServer(). */
export function useChildServer() {
	afterEach(() => {
		if (child && child.exitCode === null) child.kill();
		child = undefined;
	});
}
