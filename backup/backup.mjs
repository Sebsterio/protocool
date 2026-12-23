// Dumps the database in MONGO_URI and stores the dump in the Cloud Storage bucket BUCKET. It runs once and exits; a
// Cloud Run job starts it every day (scripts/setup-gcp.sh). That connection also keeps Atlas from pausing the free
// cluster (ADR 0021). It may only add files to the bucket, which deletes them after 30 days.
//
// The free cluster allows no snapshot of one moment (mongodump's --oplog), so a write during the dump can be in one
// collection and not yet in another.
import { execFile } from "node:child_process";
import { openAsBlob } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const { MONGO_URI, BUCKET } = process.env;
// Other addresses are for the test
const METADATA = process.env.METADATA_URL || "http://metadata.google.internal";
const STORAGE = process.env.STORAGE_URL || "https://storage.googleapis.com";

/** One line per entry, as Cloud Logging reads it. */
const log = (severity, message) => console.log(JSON.stringify({ severity, message }));

/** Without the address, which holds the password, and without the password alone. */
function redact(text) {
	const password = /^[^:]+:\/\/[^:@/]*:([^@/]*)@/.exec(MONGO_URI)?.[1];
	let decoded = password;
	try {
		decoded = decodeURIComponent(password);
	} catch {
		// Not encoded
	}
	return [MONGO_URI, password, decoded]
		.filter(Boolean)
		.reduce((result, secret) => result.replaceAll(secret, "***"), text);
}

/** Dumps to a file first: a dump that fails half-way must not be stored. On Cloud Run, files are kept in memory. */
async function dump() {
	const folder = await mkdtemp(join(tmpdir(), "backup-"));
	const file = join(folder, "dump");
	// In a file and not an argument, so that it isn't in the list of processes
	const config = join(folder, "config.yaml");
	await writeFile(config, `uri: ${JSON.stringify(MONGO_URI)}\n`, { mode: 0o600 });
	// The address may leave out the database's name
	const args = [`--config=${config}`, "--db=protocool", `--archive=${file}`, "--gzip"];
	const failure = await promisify(execFile)("mongodump", args).then(
		() => null,
		(error) => error
	);
	// Not the error itself: its message can quote the address
	if (failure)
		throw new Error(`mongodump failed: ${redact(failure.stderr || String(failure.code))}`);
	return openAsBlob(file);
}

async function store(name, blob) {
	const identity = await fetch(
		`${METADATA}/computeMetadata/v1/instance/service-accounts/default/token`,
		{ headers: { "Metadata-Flavor": "Google" } }
	);
	if (!identity.ok) throw new Error(`No access token: ${identity.status}`);
	const { access_token: token } = await identity.json();
	const query = new URLSearchParams({ uploadType: "media", ifGenerationMatch: "0", name });
	const answer = await fetch(`${STORAGE}/upload/storage/v1/b/${BUCKET}/o?${query}`, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/gzip" },
		body: blob,
	});
	if (!answer.ok) throw new Error(`Not stored: ${answer.status} ${await answer.text()}`);
	const { size } = await answer.json();
	if (Number(size) !== blob.size) throw new Error(`Stored ${size} of ${blob.size} bytes`);
}

try {
	if (!MONGO_URI || !BUCKET) throw new Error("MONGO_URI and BUCKET are required");
	const name = `protocool-${new Date().toISOString().replaceAll(":", "-")}.archive.gz`;
	const blob = await dump();
	await store(name, blob);
	log("INFO", `Stored ${name} (${blob.size} bytes)`);
} catch (error) {
	log("ERROR", `Backup failed: ${error.message}`);
	process.exitCode = 1;
}
