#!/usr/bin/env bash
# Tests a backup: restores it into a throwaway database and lists what came back. The user runs it in Google Cloud Shell
# (https://shell.cloud.google.com), from this repository, after scripts/setup-gcp.sh. It changes nothing in production,
# and the restored data never leaves Cloud Shell:
#
#   bash scripts/restore-test.sh <production project id> [backup]
#
# Without a name it takes the newest backup. To list them: gcloud storage ls gs://<production project id>-backups
#
# To restore for real, which replaces what production has now:
# 1. Run this script with the backup's name. A damaged file would destroy data: collections are dropped before the
#    backup's own data is read.
# 2. Stop the app from writing: in Atlas, make its database user read-only. A write during the restore can leave a
#    collection without its unique index.
# 3. Make a backup of what is there now, unless the database is empty, and wait until it has succeeded:
#    `gcloud run jobs execute backup --project=<production project id> --region=europe-west1 --wait`
# 4. In Atlas, make a temporary user with `readWrite` on `protocool`. With this same image, run
#    `mongorestore --archive=<file> --gzip --drop --stopOnError`, with that user's address in a --config file. Without
#    --stopOnError it reports success even when documents fail.
# 5. In Atlas, delete the collection `syncEpochs`, if there is one. That tells every device that the server was restored,
#    so that it sends all its data again and fetches everything (#338). Without this step, devices miss changes, and what
#    they sent after the backup stays lost.
# 6. Check the numbers against those of step 1, delete the temporary user, and give the app its rights back.
# Synced records that were written since the backup come back from the devices that still hold them, at their next sync. So
# a restore can't undo a change that a device still has. The rest is lost: accounts made since then, published copies,
# password changes, and the changes of a device that has never got an epoch. Accounts deleted since then come back: delete
# them again.
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
	echo "Usage: bash scripts/restore-test.sh <production project id> [backup]" >&2
	exit 1
fi
PROJECT=$1
BUCKET="gs://$PROJECT-backups"
IMAGE=protocool-backup
DATABASE=protocool-restore-test

NAME=${2:-}
if [ -z "$NAME" ]; then
	# The names hold the time, so the last one is the newest
	NAME=$(gcloud storage ls "$BUCKET" --project="$PROJECT" | grep '\.archive\.gz$' | sort | tail -n 1) || true
	if [ -z "$NAME" ]; then
		echo "No backups in $BUCKET yet. To make one:" >&2
		echo "  gcloud run jobs execute backup --project=$PROJECT --region=europe-west1 --wait" >&2
		exit 1
	fi
fi
NAME=${NAME##*/}

folder=$(mktemp -d)
tidy() {
	docker rm --force --volumes "$DATABASE" >/dev/null 2>&1 || true
	rm -rf "$folder"
}
trap tidy EXIT

echo "== Backup $NAME"
gcloud storage cp "$BUCKET/$NAME" "$folder/backup" --project="$PROJECT"
chmod 755 "$folder" # the container has a user of its own
chmod 644 "$folder/backup"
docker build --quiet --tag="$IMAGE" "$(dirname "$0")/../backup" >/dev/null

echo "== Restoring it into a throwaway database"
docker run --detach --name="$DATABASE" --network=none mongo:8 >/dev/null
for attempt in $(seq 30); do
	docker exec "$DATABASE" mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1 && break
	[ "$attempt" -lt 30 ] || { echo "The throwaway database didn't start" >&2; exit 1; }
	sleep 1
done
docker run --rm --network="container:$DATABASE" --volume="$folder:/backup:ro" "$IMAGE" \
	mongorestore --archive=/backup/backup --gzip --stopOnError

echo "== What came back"
docker exec "$DATABASE" mongosh --quiet --eval '
	const names = db.getMongo().getDBNames().filter((name) => !["admin", "config", "local"].includes(name));
	if (!names.length) { print("Nothing: the backup is empty"); quit(1); }
	for (const name of names) {
		const restored = db.getSiblingDB(name);
		for (const collection of restored.getCollectionNames().sort())
			print(`${name}.${collection}: ${restored[collection].countDocuments()}`);
	}'
echo "The backup can be restored. The throwaway database is removed now."
