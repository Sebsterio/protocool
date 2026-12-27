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
#    collection without its unique index. Pause the nightly backup too, so that it doesn't store a half-restored database:
#    `gcloud scheduler jobs pause backup --project=<production project id> --location=europe-west1`
# 3. Make a backup of what is there now, unless the database is empty, and wait until it has succeeded:
#    `gcloud run jobs execute backup --project=<production project id> --region=europe-west1 --wait`
# 4. In Atlas, make a temporary user with `readWrite` on `protocool`. Then, in Cloud Shell, from this repository, with a
#    file `config.yaml` in the folder that holds `uri: "<address of the temporary user>"`:
#      folder=$(mktemp -d) && nano "$folder/config.yaml"
#      gcloud storage cp gs://<production project id>-backups/<backup> "$folder/backup"
#      chmod 755 "$folder" && chmod 644 "$folder"/*
#    If the accounts in the database are still right, keep what the backup would undo: passwords that people have
#    replaced since, and names and addresses. As the temporary user, in mongosh, which asks for the password
#    (`docker run --rm -it mongo:8 mongosh "mongodb+srv://<host>/protocool" --username <temporary user>`):
#      db.keptAccounts.insertMany(db.account.find({}, { password: 1 }).toArray());
#      db.keptUsers.insertMany(db.user.find({}, { email: 1, emailVerified: 1, name: 1 }).toArray());
#    The restore leaves these two alone, because the backup doesn't have them. Do this once, before the first try: after a
#    restore that broke off, repeat only the `docker run` below. A duplicate key error means that they are kept already.
#    If that was for an earlier restore, and this one hasn't begun, delete them (`db.keptAccounts.drop();
#    db.keptUsers.drop();`) and keep them again: old ones would bring back old passwords. Then restore, and delete the
#    folder only once that has succeeded:
#      docker run --rm --volume="$folder:/backup:ro" protocool-backup mongorestore --config=/backup/config.yaml \
#        --archive=/backup/backup --gzip --drop --stopOnError
#      rm -r "$folder"
#    Step 1 has built the image; if Cloud Shell has forgotten it, run step 1 again. Without --stopOnError, mongorestore
#    reports success even when documents fail. While the app's user is read-only, the app answers with errors.
# 5. In mongosh, as in step 4, in this order:
#    - `db.session.deleteMany({})`: the backup brings back sessions that have been ended since, such as one on a lost
#      phone. Everyone has to log in again. What a device hasn't sent yet stays on it. (Not `drop()`: the indexes would go
#      too, and the app makes them only when it starts.)
#    - `db.verification.deleteMany({})`: the backup brings back links for a new password that have been used since.
#    - Raise each account's counter to its newest record. A backup made while someone synced can hold records that are
#      newer than the counter, and devices would then miss changes:
#        const synced = ["protocols", "entries", "settings", "archivedTargets"];
#        for (const name of synced)
#          db[name].aggregate([{ $group: { _id: "$userId", rev: { $max: "$rev" } } }]).forEach(({ _id, rev }) =>
#            db.syncCounters.updateOne({ userId: _id }, { $max: { rev } }, { upsert: true }));
#    - Delete the accounts again that were deleted since the backup. The app's log names them for as long as it is kept
#      (30 days, unless that was changed). In Cloud Shell, with a time like 2026-12-25T03:30:00Z:
#        gcloud logging read 'jsonPayload.message="Account deleted" AND timestamp>="<time of the backup>"' \
#          --project=<production project id> --format="value(jsonPayload.userId)"
#      Then, for each id:
#        const userId = ObjectId("<id>");
#        for (const name of ["protocols", "entries", "settings", "archivedTargets", "syncCounters", "publishCounters", "session", "account"])
#          db[name].deleteMany({ userId });
#        db.publicProtocols.deleteMany({ authorId: userId });
#        db.user.deleteOne({ _id: userId });
#    - Give people back the password they had last. Otherwise the backup's opens the account again, also for someone who
#      knows it and was the reason to replace it. If you kept the accounts in step 4:
#        db.keptAccounts.find().forEach(({ _id, password }) => db.account.updateOne({ _id }, { $set: { password } }));
#        db.keptUsers.find().forEach(({ _id }) => db.user.updateOne({ _id }, { $set: { email: String(_id) } }));
#        db.keptUsers.find().forEach(({ _id, ...kept }) => db.user.updateOne({ _id }, { $set: kept }));
#      (The second line avoids a conflict when two accounts have swapped addresses.) Only if all three ended without an
#      error, delete what you kept. Otherwise run them again:
#        db.keptAccounts.drop(); db.keptUsers.drop();
#      If you couldn't, find who has replaced theirs since the backup, with the command above and "Password replaced" for
#      "Account deleted". Then, for each id, end the password that came back. They set a new one with "Forgot your
#      password?", if their address was confirmed at the backup (docs/RUNBOOK.md has the rest):
#        db.account.updateMany({ userId: ObjectId("<id>") }, { $unset: { password: "" } });
#      The log has these lines only since the end of December 2026. Also change the addresses again that you have changed
#      by hand since the backup (docs/RUNBOOK.md): whoever reads the old mailbox could set a new password.
#    - Take down again the published protocols that you have taken down since the backup (docs/RUNBOOK.md).
#    - Look at the switches, which are as they were at the backup: `db.switches.find()` (docs/RUNBOOK.md).
#    - `db.syncEpochs.drop()`, last. That tells every device that the server was restored, so that it sends all its data
#      again and fetches everything (#338). Without this step, devices miss changes, and what they sent after the backup
#      stays lost.
# 6. Check the numbers against those of step 1. Also if you give up on the restore: make sure that keptAccounts and
#    keptUsers are deleted, delete the temporary user, give the app its rights back, and start the nightly backup again:
#    `gcloud scheduler jobs resume backup --project=<production project id> --location=europe-west1`
#    If you give up after it has begun, first restore the backup of step 3 in the same way: it has the newest data.
# Synced records that were written since the backup come back from the devices that still hold them, at their next sync. So
# a restore can't undo a change that a device still has. The rest is lost: accounts made since then, published copies, and
# the changes of a device that has never got an epoch.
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
