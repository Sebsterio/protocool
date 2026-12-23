#!/usr/bin/env bash
# Tests a backup: restores it into a throwaway database and lists what came back. The user runs it in Google Cloud Shell
# (https://shell.cloud.google.com), from this repository, after scripts/setup-gcp.sh. It changes nothing in production,
# and the restored data never leaves Cloud Shell:
#
#   bash scripts/restore-test.sh <production project id> [backup]
#
# Without a name it takes the newest backup. To list them: gcloud storage ls gs://<production project id>-backups
#
# To restore for real, with this same image: `mongorestore --archive=<file> --gzip --drop`, with the address of a user
# that can write to the production database in a --config file. --drop replaces each collection that is in the backup, so
# everything written since then is lost.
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
	[ -n "$NAME" ] || { echo "No backups in $BUCKET" >&2; exit 1; }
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
