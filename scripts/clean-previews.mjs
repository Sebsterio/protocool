// Removes what previews leave behind (.github/workflows/preview.yml): the tags, revisions and databases of every pull
// request that isn't open. It is safe to run at any time. It needs gcloud, signed in as the previews' deployer, and gh.
//
// Usage: PROJECT=... REGION=... SERVICE=... GITHUB_REPOSITORY=owner/name node scripts/clean-previews.mjs
import { MongoClient } from "mongodb";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const { PROJECT, REGION, SERVICE, GITHUB_REPOSITORY } = process.env;
assert(PROJECT && REGION && SERVICE && GITHUB_REPOSITORY, "A variable is missing, see Usage");

// Not execFileSync: its error holds the command's output, which can be the database's address with the password, and
// this log is public
function run(command, ...args) {
	const { status, stdout } = spawnSync(command, args, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
	});
	if (status !== 0) throw new Error(`Failed: ${command} ${args.slice(0, 3).join(" ")}`);
	return stdout.trim();
}
const gcloudRun = (...args) =>
	run("gcloud", "run", ...args, `--project=${PROJECT}`, `--region=${REGION}`, "--quiet");
/** The newest revision, and every tag with its revision: as asked for (`spec`) and as it is now (`status`). */
function describeService() {
	const { spec, status } = JSON.parse(gcloudRun("services", "describe", SERVICE, "--format=json"));
	return {
		newest: status.latestCreatedRevisionName,
		traffic: [...spec.traffic, ...(status.traffic ?? [])],
	};
}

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
async function removeTags() {
	// Cloud Run refuses the change when a deploy changes the service at the same moment. It also can't make it while the
	// newest revision is one that doesn't start: the URLs then stay until the next good deploy, and this keeps failing.
	for (let attempt = 1; ; attempt++) {
		const allTags = new Set(describeService().traffic.flatMap(({ tag }) => tag ?? []));
		const tags = leftOver([...allTags], /^pr-(\d+)$/);
		try {
			if (tags.length)
				gcloudRun("services", "update-traffic", SERVICE, `--remove-tags=${tags.join(",")}`);
			return tags;
		} catch (error) {
			if (attempt === 3) throw error;
			await sleep(10_000);
		}
	}
}

function removeRevisions() {
	const list = ["revisions", "list", `--service=${SERVICE}`, "--format=value(metadata.name)"];
	const names = gcloudRun(...list).split("\n");
	// Cloud Run refuses to delete the newest revision, and one that still has its tag. A later run removes them.
	const { newest, traffic } = describeService();
	const kept = [newest, ...traffic.map((t) => t.revisionName)];
	const revisions = leftOver(names, /-pr-(\d+)-[\d-]+$/).filter((name) => !kept.includes(name));
	for (const name of revisions) gcloudRun("revisions", "delete", name);
	return revisions;
}

async function removeDatabases() {
	const secret = ["secrets", "versions", "access", "latest", "--secret=mongo-uri"];
	const uri = run("gcloud", ...secret, `--project=${PROJECT}`);
	const connect = async () => new MongoClient(uri).connect();
	const client = await connect().catch((error) => {
		// Not its message, which could quote the address
		throw new Error(`Can't connect to the previews' database: ${error.name}`);
	});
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
		return names;
	} finally {
		await client.close();
	}
}

// When one part fails, the others still run
for (const [what, remove] of Object.entries({
	Tags: removeTags,
	Revisions: removeRevisions,
	Databases: removeDatabases,
})) {
	try {
		console.log(`${what} removed:`, await remove());
	} catch (error) {
		console.error(`${what}: ${error.message}`);
		process.exitCode = 1;
	}
}
