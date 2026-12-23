// Tests the backup image (CI's `image` job, on Linux) against an in-memory MongoDB and a stand-in for Google's servers:
// it makes a backup, restores it into another database and compares the two. It also checks that nothing is stored, and
// that it exits with an error, when the login is refused, the database is empty, or the dump breaks half-way, and that
// the password isn't shown.
//
// Usage: docker build -t protocool-backup backup && node scripts/backup-smoke.mjs protocool-backup
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";

const image = process.argv[2];
assert(image, "Usage: node scripts/backup-smoke.mjs <image>");

// Not the synchronous one: the stand-in below has to answer meanwhile
const docker = (...args) =>
	new Promise((resolve) => {
		execFile("docker", ["run", "--rm", "--network=host", ...args], (error, stdout, stderr) =>
			resolve({ code: error ? (error.code ?? 1) : 0, output: stdout + stderr })
		);
	});

const stored = [];
let sizeOffset = 0;
const google = createServer((req, res) => {
	const url = new URL(req.url, "http://localhost");
	const json = (body) =>
		res.setHeader("content-type", "application/json").end(JSON.stringify(body));
	if (url.pathname === "/computeMetadata/v1/instance/service-accounts/default/token") {
		if (req.headers["metadata-flavor"] !== "Google") return res.writeHead(403).end();
		return json({ access_token: "test-token" });
	}
	const isUpload =
		req.method === "POST" &&
		url.pathname === "/upload/storage/v1/b/test-bucket/o" &&
		url.searchParams.get("uploadType") === "media" &&
		url.searchParams.get("ifGenerationMatch") === "0" &&
		req.headers.authorization === "Bearer test-token";
	if (!isUpload) return res.writeHead(400).end("Unexpected request");
	void buffer(req).then((data) => {
		stored.push({ name: url.searchParams.get("name"), data });
		json({ size: String(data.length + sizeOffset) }); // Google sends it as text
	});
});
await new Promise((resolve) => google.listen(0, "127.0.0.1", resolve));
const GOOGLE = `http://127.0.0.1:${google.address().port}`;

const backUp = (uri, ...options) =>
	docker(
		...options,
		`--env=MONGO_URI=${uri}`,
		"--env=BUCKET=test-bucket",
		`--env=METADATA_URL=${GOOGLE}`,
		`--env=STORAGE_URL=${GOOGLE}`,
		image
	);

const mongod = await MongoMemoryReplSet.create({
	replSet: { count: 1, storageEngine: "wiredTiger" },
});
const folder = mkdtempSync(join(tmpdir(), "backup-smoke-"));
const client = new MongoClient(mongod.getUri());
try {
	await client.connect();
	const db = client.db("protocool");
	const entries = Array.from({ length: 500 }, (_, i) => ({
		_id: new ObjectId(),
		userId: new ObjectId(),
		rev: i,
		at: new Date(i),
		text: "ż🏋️".repeat(i % 7),
	}));
	await db.collection("entries").insertMany(entries);
	await db
		.collection("entries")
		.createIndex({ userId: 1, rev: 1 }, { unique: true, name: "byRev" });
	await client.db("other").collection("private").insertOne({ secret: true });

	const backup = await backUp(mongod.getUri());
	assert.equal(backup.code, 0, backup.output);
	assert.equal(stored.length, 1);
	const [{ name, data }] = stored;
	assert.match(name, /^protocool-\d{4}-\d\d-\d\dT[\d.-]+Z\.archive\.gz$/);
	assert.match(backup.output, /"severity":"INFO".*: 500 documents, 1 collections, /);

	writeFileSync(join(folder, "backup"), data);
	chmodSync(folder, 0o755); // the container has a user of its own
	const restore = await docker(
		`--volume=${folder}:/backup:ro`,
		image,
		"mongorestore",
		`--uri=${mongod.getUri()}`,
		"--archive=/backup/backup",
		"--gzip",
		"--nsFrom=protocool.*",
		"--nsTo=restored.*"
	);
	assert.equal(restore.code, 0, restore.output);
	const restored = client.db("restored");
	const collections = await restored.listCollections({}, { nameOnly: true }).toArray();
	assert.deepEqual(
		collections.map((c) => c.name),
		["entries"],
		"The backup holds more or less than the app's database"
	);
	assert.deepEqual(await restored.collection("entries").find().sort({ rev: 1 }).toArray(), entries);
	assert.deepEqual(
		await restored.collection("entries").indexes(),
		await db.collection("entries").indexes()
	);

	const { host } = new URL(mongod.getUri());
	const withPassword = `mongodb://someone:pass%2Fword@${host.split(",")[0]}/protocool?serverSelectionTimeoutMS=3000`;
	const refused = await backUp(withPassword);

	// Stands in for a mongodump that breaks half-way and shows the address, with and without the escapes
	const broken = join(folder, "mongodump");
	const script = `#!/bin/sh
for arg; do
	case "$arg" in
	--archive=*) echo "half a dump" > "\${arg#*=}" ;;
	--config=*) cat "\${arg#*=}" >&2 ;;
	esac
done
echo "can't log in with pass/word" >&2
exit 1
`;
	writeFileSync(broken, script);
	chmodSync(broken, 0o755);
	const halfWay = await backUp(withPassword, `--volume=${broken}:/usr/bin/mongodump:ro`);
	assert.match(halfWay.output, /can't log in with \*\*\*/, "The stand-in didn't run");

	await client.db("protocool").dropDatabase();
	const empty = await backUp(mongod.getUri());
	assert.match(empty.output, /The database is empty/);

	for (const failed of [refused, halfWay, empty]) {
		assert.notEqual(failed.code, 0, "It should have failed");
		assert.match(failed.output, /"severity":"ERROR"/);
		assert.doesNotMatch(failed.output, /pass(%2F|\/)word/, "The password is in the output");
	}
	assert.equal(stored.length, 1, "A failed backup was stored");
	await db.collection("entries").insertMany(entries);

	sizeOffset = -1;
	const partial = await backUp(mongod.getUri("protocool"));
	assert.notEqual(partial.code, 0, "A backup that is only partly stored should fail");
	assert.match(partial.output, /Stored \d+ of \d+ bytes/); // so an address with the database's name works too

	console.log(`BACKUP SMOKE PASSED (${data.length} bytes)`);
} finally {
	await client.close();
	await mongod.stop();
	google.close();
	rmSync(folder, { recursive: true });
}
