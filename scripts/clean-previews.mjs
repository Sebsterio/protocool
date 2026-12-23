// Removes what previews leave behind (.github/workflows/preview.yml): the tags, revisions and databases of every pull
// request that isn't open. It is safe to run at any time. It needs gcloud, signed in as the previews' deployer, and gh.
//
// Usage: PROJECT=... REGION=... SERVICE=... GITHUB_REPOSITORY=owner/name node scripts/clean-previews.mjs
import { MongoClient } from "mongodb";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const { PROJECT, REGION, SERVICE, GITHUB_REPOSITORY } = process.env;
assert(PROJECT && REGION && SERVICE && GITHUB_REPOSITORY, "A variable is missing, see Usage");

const run = (command, ...args) =>
	execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const gcloudRun = (...args) =>
	run("gcloud", "run", ...args, `--project=${PROJECT}`, `--region=${REGION}`, "--quiet");

/**
 * The names that belong to a pull request that isn't open. The pattern's first group is the pull request's number. Call
 * it with names that are already listed: a preview made after the list of open pull requests would look left over.
 */
function leftOver(names, pattern) {
	const path = `repos/${GITHUB_REPOSITORY}/pulls?state=open&per_page=100`;
	const open = run("gh", "api", "--paginate", path, "--jq", ".[].number").split("\n");
	return names.filter((name) => {
		const number = pattern.exec(name)?.[1];
		return number && !open.includes(number);
	});
}

// Without its tag a revision has no URL, so nobody can reach it
const service = JSON.parse(gcloudRun("services", "describe", SERVICE, "--format=json"));
const allTags = service.spec.traffic.flatMap(({ tag }) => tag ?? []);
const tags = leftOver(allTags, /^pr-(\d+)$/);
if (tags.length)
	gcloudRun("services", "update-traffic", SERVICE, `--remove-tags=${tags.join(",")}`);
console.log("Tags removed:", tags);

// Cloud Run refuses to delete the newest revision. A later run removes it.
const newest = service.status.latestCreatedRevisionName;
const allRevisions = gcloudRun(
	"revisions",
	"list",
	`--service=${SERVICE}`,
	"--format=value(metadata.name)"
).split("\n");
const revisions = leftOver(allRevisions, /-pr-(\d+)-[\d-]+$/).filter((name) => name !== newest);
for (const name of revisions) gcloudRun("revisions", "delete", name);
console.log("Revisions removed:", revisions);

const uri = run(
	"gcloud",
	"secrets",
	"versions",
	"access",
	"latest",
	"--secret=mongo-uri",
	`--project=${PROJECT}`
);
let client;
try {
	client = await new MongoClient(uri).connect();
} catch (error) {
	// Not its message, which could quote the address and so the password: this log is public
	console.error(`Can't connect to the previews' database: ${error.name}`);
	process.exit(1);
}
try {
	const { databases } = await client.db().admin().listDatabases({ nameOnly: true });
	const names = leftOver(
		databases.map(({ name }) => name),
		/^pr-(\d+)$/
	);
	for (const name of names) {
		// The database user may not drop a database. One without collections is gone too.
		const db = client.db(name);
		for (const collection of await db.listCollections({}, { nameOnly: true }).toArray())
			await db.dropCollection(collection.name);
	}
	console.log("Databases removed:", names);
} finally {
	await client.close();
}
