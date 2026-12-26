// Starts the app for the end-to-end tests: an in-memory single-node MongoDB replica set (for transactions) and the production server (server/server.ts), which serves the
// client build. Playwright runs this as its webServer (playwright.config.mjs).
//
// No .env or secrets: every variable the server reads is set here, and dotenv never overrides a variable that is
// already set. Run `npm run client-build` first.
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { mailboxOf } from "./mailbox-file.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

if (!existsSync(`${root}client/dist/index.html`)) {
	console.error("e2e server: no client build. Run `npm run client-build` first.");
	process.exit(1);
}

const port = process.env.E2E_PORT || "5055";

// One database folder per checkout and port, emptied at every start. On Windows, Playwright force-kills this process
// when the tests end, so stop() never runs; with mongodb-memory-server's default random temp folder, every run would
// leave about 260 MB behind.
const checkout = createHash("sha256").update(root.toLowerCase()).digest("hex").slice(0, 8);
const dbPath = path.join(tmpdir(), `protocool-e2e-${port}-${checkout}`);
try {
	rmSync(dbPath, { recursive: true, force: true });
} catch (err) {
	console.error(
		`e2e server: can't empty ${dbPath} (${err.code}). Is an earlier e2e mongod still running?`
	);
	process.exit(1);
}
mkdirSync(dbPath, { recursive: true });

const mongod = await MongoMemoryReplSet.create({
	replSet: { count: 1, storageEngine: "wiredTiger" },
	instanceOpts: [{ dbPath, launchTimeout: 60_000 }],
});

process.env.MONGO_URI = mongod.getUri("e2e");
process.env.BETTER_AUTH_SECRET = "e2e-better-auth-secret-0123456789-abcdef"; // a dummy, not a secret (32+ characters)
process.env.NODE_ENV = "production";
process.env.PORT = port;
process.env.APP_URL = `http://localhost:${port}`; // the Origin the browser sends
// Emails go to a file instead of the provider, one JSON line each; the tests read it (pages/mailbox.js)
process.env.RESEND_API_KEY = "e2e-dummy-key"; // a dummy, not a secret
process.env.EMAIL_FROM = "Protocool <e2e@example.com>";
const mailbox = mailboxOf(port);
writeFileSync(mailbox, "");
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
	if (String(url) !== "https://api.resend.com/emails") return realFetch(url, init);
	appendFileSync(mailbox, `${init.body}\n`);
	return new Response("{}");
};
process.env.LOG_LEVEL = "warn"; // keep the Playwright output readable

async function stop() {
	await mongod.stop();
	process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

await import("../../server/server.ts");
