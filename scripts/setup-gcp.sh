#!/usr/bin/env bash
# Creates everything the app needs on Google Cloud (ADR 0009, epic #29): two projects, their identities, image
# registries, secrets and services, and the bucket for backups. The user runs it in Google Cloud Shell
# (https://shell.cloud.google.com), after creating the billing account and the two Atlas projects:
#
#   git clone https://github.com/Sebsterio/protocool && cd protocool
#   gcloud billing accounts list
#   bash scripts/setup-gcp.sh <billing account id> <production project id> <previews project id>
#
# A project id is unique in all of Google Cloud: 6 to 30 lower-case letters, digits and hyphens. The script asks for the
# database addresses, of which it shows only the host, and for Resend's key. It can be run again, with the ids in the same order: it skips what
# exists, and asks again for a secret that has no value yet. It never changes a secret that has one. To replace a wrong
# one, find its number with `gcloud secrets versions list <secret> --project=<project>`, remove it with
# `gcloud secrets versions destroy <number> --secret=<secret> --project=<project>`, and run the script again. Not for
# resend-api-key while the app uses it: docs/RUNBOOK.md says how.
#
# It also creates the alerts, which go to the email address of the account that runs it. Use the same account each time.
# And it builds the image of the daily backup (backup/) and puts it into use, so run it again after a change to that. An
# image that is still current isn't built again. To build it anyway, to pick up newer Node and Debian packages or because
# the image is gone, put `REBUILD_BACKUP=1` in front of the command.
#
# Not here: the spend caps (Google Cloud console) and GitHub's `production` environment (#29, step 8).
set -euo pipefail

if [ $# -ne 3 ]; then
	echo "Usage: bash scripts/setup-gcp.sh <billing account id> <production project id> <previews project id>" >&2
	exit 1
fi
BILLING=$1 PROD=$2 PREVIEWS=$3
if [ "$PROD" = "$PREVIEWS" ]; then
	echo "Production and previews need a project each: preview code runs before it is reviewed" >&2
	exit 1
fi

REGION=europe-west1
SERVICE=protocool
REPOSITORY=app # in Artifact Registry
BACKUP=$(dirname "$0")/../backup # what the backup's image is built from
RUNTIME=app-runtime # the service account that the app runs as; Google wants 6 to 30 characters
# The numeric id of Sebsterio/protocool on GitHub: it survives a rename, and nobody else can ever get it
GITHUB_REPO_ID=270023622
# Google's sample page: it holds the service's place until the first release
PLACEHOLDER=us-docker.pkg.dev/cloudrun/container/hello
export CLOUDSDK_CORE_DISABLE_PROMPTS=1

step() { printf '\n== %s\n' "$*"; }
die() { echo "$*" >&2 && exit 1; }
# Also false when the question itself fails, so use it only before a `create` that refuses to replace what exists.
# Everything else asks with `query`.
exists() { "$@" >/dev/null 2>&1; }
# A new project, API or identity can take a few minutes to be known everywhere
query() { # prints the command's answer
	local attempt out
	for attempt in 1 2 3 4 5 6; do
		out=$("$@") && printf '%s\n' "$out" && return
		echo "   not ready yet (attempt $attempt of 6), waiting 20 seconds" >&2
		sleep 20
	done
	echo "Failed: ${*:1:5} ... If the reason above looks temporary, run the script again" >&2
	return 1
}
retry() { query "$@" >/dev/null; }
account() { echo "$2@$1.iam.gserviceaccount.com"; }

# The label stops a rerun with the two ids swapped: it would let pull requests into production
create_project() { # project, role
	local role
	step "Project $1 ($2)"
	if role=$(gcloud projects describe "$1" --format="value(labels.role)" 2>/dev/null); then
		[ "$role" = "$2" ] || die "Project $1 exists, but this script didn't create it for $2. Are the ids in the right order?"
	else
		gcloud projects create "$1" --labels="role=$2"
	fi
	retry gcloud billing projects link "$1" --billing-account="$BILLING"
}

create_account() { # project, name, description
	exists gcloud iam service-accounts describe "$(account "$1" "$2")" --project="$1" ||
		retry gcloud iam service-accounts create "$2" --project="$1" --description="$3"
}

# Lets GitHub Actions act as a service account, without a stored key, when the condition holds for the workflow run
trust_github() { # project, pool, condition, service account's name
	local project=$1 pool=$2 condition=$3 name=$4 number rules
	number=$(query gcloud projects describe "$project" --format="value(projectNumber)")
	rules=(
		--issuer-uri="https://token.actions.githubusercontent.com"
		--attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id"
		--attribute-condition="assertion.repository_id == '$GITHUB_REPO_ID'$condition"
	)
	exists gcloud iam workload-identity-pools describe "$pool" --project="$project" --location=global ||
		retry gcloud iam workload-identity-pools create "$pool" --project="$project" --location=global
	exists gcloud iam workload-identity-pools providers describe github --project="$project" --location=global \
		--workload-identity-pool="$pool" ||
		retry gcloud iam workload-identity-pools providers create-oidc github --project="$project" --location=global \
			--workload-identity-pool="$pool" \
			"${rules[@]}"
	# A rerun brings the rules of an existing one up to date
	retry gcloud iam workload-identity-pools providers update-oidc github --project="$project" --location=global \
		--workload-identity-pool="$pool" "${rules[@]}"
	retry gcloud iam service-accounts add-iam-policy-binding "$(account "$project" "$name")" --project="$project" \
		--role=roles/iam.workloadIdentityUser \
		--member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$GITHUB_REPO_ID"
	SUMMARY+="$name
  workload_identity_provider: projects/$number/locations/global/workloadIdentityPools/$pool/providers/github
  service_account: $(account "$project" "$name")
"
}

create_registry() { # project, days to keep an image, how many of the newest to keep anyway
	local policy
	exists gcloud artifacts repositories describe "$REPOSITORY" --project="$1" --location="$REGION" ||
		retry gcloud artifacts repositories create "$REPOSITORY" --project="$1" --location="$REGION" \
			--repository-format=docker
	policy=$(mktemp)
	cat >"$policy" <<-JSON
		[
			{"name": "delete-old", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "$2d"}},
			{"name": "keep-newest", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": $3}}
		]
	JSON
	retry gcloud artifacts repositories set-cleanup-policies "$REPOSITORY" --project="$1" --location="$REGION" \
		--policy="$policy" --no-dry-run
	rm "$policy"
}

allow_registry() { # project, service account's name, role
	retry gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" --project="$1" --location="$REGION" \
		--member="serviceAccount:$(account "$1" "$2")" --role="$3"
}

create_secret() { # project, secret, the service account that reads it
	exists gcloud secrets describe "$2" --project="$1" ||
		retry gcloud secrets create "$2" --project="$1" --replication-policy=user-managed --locations="$REGION"
	retry gcloud secrets add-iam-policy-binding "$2" --project="$1" \
		--member="serviceAccount:$(account "$1" "$3")" --role=roles/secretmanager.secretAccessor
}

has_value() { # project, secret
	local states
	# `exit`, because a failed question must not count as "no value"
	states=$(query gcloud secrets versions list "$2" --project="$1" --format="value(name,state)") || exit 1
	[ -n "$states" ] || return 1
	grep -qiE 'enabled|disabled|destroyed' <<<"$states" || die "Can't tell whether $2 in $1 has a value"
	grep -qiw enabled <<<"$states"
}

generate_secret() { # project, secret
	has_value "$1" "$2" ||
		openssl rand -base64 32 | tr -d '\n' | gcloud secrets versions add "$2" --project="$1" --data-file=- >/dev/null
}

# The host has no @ after it: an unescaped one in the password would show part of the password as the host
ADDRESS='^mongodb\+srv://[^:/@[:space:]]+:[^:/@[:space:]]+@([[:alnum:].-]+)(/[^@[:space:]]*)?$'
BAD_ESCAPE='%(.?$|[^[:xdigit:]]|.[^[:xdigit:]])'
PRODUCTION_HOST=""
# From an earlier run, when production's address has a value already. False when it has none yet
read_production_host() {
	[ -z "$PRODUCTION_HOST" ] || return 0
	has_value "$PROD" mongo-uri || return 1
	PRODUCTION_HOST=$(query gcloud secrets versions access latest --secret=mongo-uri --project="$PROD" |
		sed -nE 's|^mongodb\+srv://[^@]*@([^/@?]+).*$|\1|p') || exit 1
	[ -n "$PRODUCTION_HOST" ] || die "Can't tell which database is production's, so previews could get it"
}
ask_secret() { # project, secret, question
	local value host path
	has_value "$1" "$2" && return
	if [ "$1" = "$PREVIEWS" ] && ! read_production_host; then
		echo "Skipped: add production's database address first, so that previews can't get the same one"
		MISSING+="  $2 in $1"$'\n'
		return
	fi
	while true; do
		read -rsp "$3 (not shown; Enter to skip for now): " value
		echo
		if [ -z "$value" ]; then
			MISSING+="  $2 in $1"$'\n'
			return
		fi
		if [[ ! $value =~ $ADDRESS || $value == *[\<\>]* ]]; then
			echo "It must look like mongodb+srv://user:password@host/database, with the real password in it."
			echo "In the password, write @ as %40, / as %2F and : as %3A"
			continue
		fi
		host=${BASH_REMATCH[1]} path=${BASH_REMATCH[2]}
		if [[ $value =~ $BAD_ESCAPE ]]; then
			echo "A % must be followed by two of 0-9 and A-F. In the password, write % as %25"
			continue
		fi
		if [ "$1/$2" = "$PROD/mongo-uri" ] && [[ ! $path =~ ^/[^?] ]]; then
			echo "Add the database's name after the host: $host/protocool (before the ? if there is one)"
			continue
		fi
		if [ "$1" = "$PREVIEWS" ] && [ "${host,,}" = "${PRODUCTION_HOST,,}" ]; then
			echo "That is the production database ($host): previews run code that nobody has reviewed"
			continue
		fi
		[ "$1/$2" != "$PROD/mongo-uri" ] || PRODUCTION_HOST=$host
		break
	done
	printf %s "$value" | gcloud secrets versions add "$2" --project="$1" --data-file=- >/dev/null
	echo "Stored in $1. The host is $host"
}

ask_email_key() { # project
	local value
	has_value "$1" resend-api-key && return
	while true; do
		read -rsp "Resend's API key, which may only send emails (not shown; Enter to skip for now): " value
		echo
		if [ -z "$value" ]; then
			MISSING+="  resend-api-key in $1"$'\n'
			return
		fi
		[[ ! $value =~ ^re_[[:alnum:]_]+$ ]] || break
		echo "It must start with re_ and have no spaces"
	done
	printf %s "$value" | gcloud secrets versions add resend-api-key --project="$1" --data-file=- >/dev/null
	echo "Stored in $1"
}

# The service exists before the first release, so that the deployer needs rights to this service only, and none to
# make a service public.
create_service() { # project, the service account that deploys
	local services
	# `deploy` would replace the live app, so a failed question must stop the script
	services=$(query gcloud run services list --project="$1" --region="$REGION" --format="value(metadata.name)")
	grep -qx "$SERVICE" <<<"$services" ||
		retry gcloud run deploy "$SERVICE" --project="$1" --region="$REGION" --image="$PLACEHOLDER" \
			--service-account="$(account "$1" "$RUNTIME")" --max-instances=1 --no-invoker-iam-check
	retry gcloud run services add-iam-policy-binding "$SERVICE" --project="$1" --region="$REGION" \
		--member="serviceAccount:$(account "$1" "$2")" --role=roles/run.developer
	retry gcloud iam service-accounts add-iam-policy-binding "$(account "$1" "$RUNTIME")" --project="$1" \
		--member="serviceAccount:$(account "$1" "$2")" --role=roles/iam.serviceAccountUser
}

# Whether the job's image was built from backup/ as it is now. Its tag ends with a hash of those files. An older tag has
# only the time (UTC) when it was built, which is compared with the last commit that changed the files.
is_current() { # image, hash of backup/
	local changed
	[ -z "${REBUILD_BACKUP:-}" ] || return 1
	[[ $1 != *-"$2" ]] || return 0
	[[ $1 =~ :([0-9]{8}-[0-9]{6})$ ]] || return 1
	changed=$(git -C "$BACKUP" status --porcelain -- .) && [ -z "$changed" ] || return 1
	changed=$(TZ=UTC git -C "$BACKUP" log -1 --date=format-local:%Y%m%d-%H%M%S --format=%cd -- .) || return 1
	[[ -n $changed && ${BASH_REMATCH[1]} > $changed ]]
}

# The daily backup: a job that runs as `backup`, and a schedule that starts it. Cloud Shell has Docker.
create_backup() { # project
	local job=backup account image images hash uri action=create
	account=$(account "$1" backup)
	if ! has_value "$1" mongo-uri-backup; then
		echo "Skipped: the job needs mongo-uri-backup, which has no value yet"
		return
	fi
	images=$(query gcloud run jobs list --project="$1" --region="$REGION" \
		--format="value(metadata.name,spec.template.spec.template.spec.containers[0].image)")
	image=$(awk -v job="$job" '$1 == job { print $2 }' <<<"$images")
	hash=$(find "$BACKUP" -type f -print0 | LC_ALL=C sort -z | xargs -0 cat | sha256sum | cut -c1-12)
	# The build downloads its base from Docker Hub, which can take an hour in Cloud Shell
	if [ -n "$image" ] && is_current "$image" "$hash"; then
		echo "The image is current: $image"
	else
		image="$REGION-docker.pkg.dev/$1/$REPOSITORY/$job:$(date -u +%Y%m%d-%H%M%S)-$hash"
		docker build --pull --tag="$image" "$BACKUP"
		retry gcloud auth configure-docker "$REGION-docker.pkg.dev"
		retry docker push "$image"
	fi
	retry gcloud run jobs deploy "$job" --project="$1" --region="$REGION" --image="$image" \
		--service-account="$account" --set-env-vars="BUCKET=$1-backups" \
		--set-secrets="MONGO_URI=mongo-uri-backup:latest" \
		--cpu=1 --memory=1Gi --tasks=1 --max-retries=1 --task-timeout=10m
	retry gcloud run jobs add-iam-policy-binding "$job" --project="$1" --region="$REGION" \
		--member="serviceAccount:$account" --role=roles/run.invoker
	uri="https://run.googleapis.com/v2/projects/$1/locations/$REGION/jobs/$job:run"
	exists gcloud scheduler jobs describe "$job" --project="$1" --location="$REGION" && action=update
	retry gcloud scheduler jobs "$action" http "$job" --project="$1" --location="$REGION" \
		--schedule="30 3 * * *" --time-zone=Etc/UTC --uri="$uri" --http-method=POST \
		--oauth-service-account-email="$account"
	echo "Making the first backup"
	if gcloud run jobs execute "$job" --project="$1" --region="$REGION" --wait; then
		echo "Stored in gs://$1-backups"
	else
		echo "THE FIRST BACKUP FAILED. The job's log in the Google Cloud console has the reason. It is expected only if that"
		echo "is 'The database is empty', which it is until someone has signed up. To try again:"
		echo "  gcloud run jobs execute $job --project=$1 --region=$REGION --wait"
	fi
}

# The address that gets the alerts: the one that runs this script
email_channel() { # project
	local email channels
	# `exit`, because `set -e` doesn't hold inside the `$(...)` that this runs in
	email=$(query gcloud config get-value account) || exit 1
	[[ $email == *@* ]] || die "Can't tell which account runs this. Run: gcloud auth login"
	channels=$(query gcloud beta monitoring channels list --project="$1" \
		--filter="type=\"email\" AND labels.email_address=\"$email\"" --format="value(name)") || exit 1
	[ -n "$channels" ] ||
		channels=$(query gcloud beta monitoring channels create --project="$1" --type=email \
			--display-name="$email" --channel-labels="email_address=$email" --format="value(name)") || exit 1
	[ -n "$channels" ] || die "The email channel for the alerts wasn't created"
	head -n 1 <<<"$channels"
}

# Sends an email when a line that matches the filter is logged, at most once an hour. An alert that exists is left as it
# is: to change one, delete it in the Google Cloud console and run the script again.
create_alert() { # project, channel, name, filter with its quotes escaped for JSON, what to do
	local alerts policy
	alerts=$(query gcloud monitoring policies list --project="$1" --format="value(displayName)")
	grep -qxF "$3" <<<"$alerts" && return
	policy=$(mktemp)
	cat >"$policy" <<-JSON
		{
			"displayName": "$3",
			"documentation": {"mimeType": "text/markdown", "content": "$5"},
			"combiner": "OR",
			"conditions": [{"displayName": "An error was logged", "conditionMatchedLog": {"filter": "$4"}}],
			"alertStrategy": {"notificationRateLimit": {"period": "3600s"}, "autoClose": "86400s"},
			"notificationChannels": ["$2"]
		}
	JSON
	retry gcloud monitoring policies create --project="$1" --policy-from-file="$policy"
	rm "$policy"
}

# Google may give its default account the Editor role on a new project. Nothing here uses that account.
drop_default_editor() { # project
	local editors member
	editors=$(query gcloud projects get-iam-policy "$1" --flatten="bindings[].members" \
		--filter="bindings.role=roles/editor" --format="value(bindings.members)")
	member=$(grep -- '-compute@developer.gserviceaccount.com$' <<<"$editors" || true)
	[ -z "$member" ] ||
		retry gcloud projects remove-iam-policy-binding "$1" --member="$member" --role=roles/editor --condition=None
}

SUMMARY="" MISSING=""
APIS=(run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com iam.googleapis.com
	iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com)

create_project "$PROD" production
create_project "$PREVIEWS" previews

# ---------------- Production ----------------

step "Production: APIs"
retry gcloud services enable --project="$PROD" "${APIS[@]}" storage.googleapis.com cloudscheduler.googleapis.com billingbudgets.googleapis.com \
	monitoring.googleapis.com clouderrorreporting.googleapis.com

step "Production: identities"
create_account "$PROD" "$RUNTIME" "Runs the app"
create_account "$PROD" backup "Runs the daily backup"
create_account "$PROD" image-builder "GitHub Actions: stores the images built from main"
create_account "$PROD" releaser "GitHub Actions: deploys an approved release"
create_account "$PROD" backup-watcher "GitHub Actions: checks that there are new backups"
trust_github "$PROD" main-builds " && assertion.event_name == 'push' && assertion.ref == 'refs/heads/main'" image-builder
# GitHub adds `environment` when the job names one. It waits for an approval only if the environment has a reviewer.
trust_github "$PROD" releases " && assertion.environment == 'production' && assertion.event_name == 'workflow_dispatch' && assertion.ref == 'refs/heads/main'" releaser
trust_github "$PROD" backup-watch " && assertion.event_name in ['schedule', 'workflow_dispatch'] && assertion.ref == 'refs/heads/main'" backup-watcher

step "Production: images"
create_registry "$PROD" 30 10
allow_registry "$PROD" image-builder roles/artifactregistry.writer
allow_registry "$PROD" releaser roles/artifactregistry.reader

step "Production: backups"
BUCKET="gs://$PROD-backups"
exists gcloud storage buckets describe "$BUCKET" ||
	retry gcloud storage buckets create "$BUCKET" --project="$PROD" --location="$REGION" \
		--uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0
lifecycle=$(mktemp)
echo '{"rule": [{"action": {"type": "Delete"}, "condition": {"age": 30}}]}' >"$lifecycle"
retry gcloud storage buckets update "$BUCKET" --lifecycle-file="$lifecycle"
rm "$lifecycle"
# It can add a backup, but not read, replace or delete one
retry gcloud storage buckets add-iam-policy-binding "$BUCKET" \
	--member="serviceAccount:$(account "$PROD" backup)" --role=roles/storage.objectCreator
# It can list the backups, but not read one: this role is about the bucket, not about what is in the files
retry gcloud storage buckets add-iam-policy-binding "$BUCKET" \
	--member="serviceAccount:$(account "$PROD" backup-watcher)" --role=roles/storage.legacyBucketReader

step "Production: secrets"
create_secret "$PROD" better-auth-secret "$RUNTIME"
create_secret "$PROD" mongo-uri "$RUNTIME"
create_secret "$PROD" mongo-uri-backup backup
create_secret "$PROD" resend-api-key "$RUNTIME"
generate_secret "$PROD" better-auth-secret
ask_secret "$PROD" mongo-uri "Production database address, for the app's user"
ask_secret "$PROD" mongo-uri-backup "Production database address, for the read-only backup user"
ask_email_key "$PROD"

step "Production: service"
create_service "$PROD" releaser
drop_default_editor "$PROD"

# ----------------- Previews -----------------

step "Previews: APIs"
retry gcloud services enable --project="$PREVIEWS" "${APIS[@]}"

step "Previews: identities"
create_account "$PREVIEWS" "$RUNTIME" "Runs the previews"
create_account "$PREVIEWS" previewer "GitHub Actions: builds, deploys and removes previews"
# Any workflow of the repository, so also one that a pull request changes. That is why previews have their own project.
# Pull requests from forks get no token from GitHub.
trust_github "$PREVIEWS" previews "" previewer

step "Previews: images"
create_registry "$PREVIEWS" 14 3
allow_registry "$PREVIEWS" previewer roles/artifactregistry.writer

step "Previews: secrets"
create_secret "$PREVIEWS" better-auth-secret "$RUNTIME"
create_secret "$PREVIEWS" mongo-uri "$RUNTIME"
# To remove a closed pull request's database (scripts/clean-previews.mjs). A preview's own code can read it anyway.
create_secret "$PREVIEWS" mongo-uri previewer
generate_secret "$PREVIEWS" better-auth-secret
ask_secret "$PREVIEWS" mongo-uri "Previews database address"

step "Previews: service"
create_service "$PREVIEWS" previewer
drop_default_editor "$PREVIEWS"

# ------------------ Budget ------------------

step "Budget alert"
BUDGET="Protocool monthly"
budgets=$(query gcloud billing budgets list --billing-account="$BILLING" --billing-project="$PROD" \
	--format="value(displayName)")
# 1 in the billing account's own currency. It only sends emails.
grep -qx "$BUDGET" <<<"$budgets" ||
	retry gcloud billing budgets create --billing-account="$BILLING" --billing-project="$PROD" \
		--display-name="$BUDGET" --budget-amount=1 --calendar-period=month \
		--threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0

# ------------------ Alerts ------------------

# Only for production: a preview may fail. Error Reporting, in the console, groups the same errors.
step "Production: alerts by email"
CHANNEL=$(email_channel "$PROD")
create_alert "$PROD" "$CHANNEL" "Protocool: the app has an error" \
	'resource.type=\"cloud_run_revision\" AND severity>=ERROR' \
	"The app logged an error, answered with a 5xx, or didn't start. Look at Error Reporting and the logs of the service."
# The second type is the schedule that starts the job
create_alert "$PROD" "$CHANNEL" "Protocool: a backup failed" \
	'(resource.type=\"cloud_run_job\" OR resource.type=\"cloud_scheduler_job\") AND severity>=ERROR' \
	"The daily backup failed or didn't start. Backups are deleted after 30 days, so don't leave it. The reason is in the logs of the Cloud Run job backup."

# ------------------ Backup ------------------

# Last, because building an image can fail, and everything above protects the projects or limits the cost
step "Production: daily backup"
create_backup "$PROD"

step "Done. For the GitHub workflows (none of this is secret):"
echo "$SUMMARY"
for project in "$PROD" "$PREVIEWS"; do
	query gcloud run services describe "$SERVICE" --project="$project" --region="$REGION" --format="value(status.url)"
done
cat <<TEXT

Before any workflow deploys:
- On GitHub, create the environment "production" with yourself as required reviewer, for the branch main only,
  and don't let administrators bypass it. Without it, a release needs no approval.
- In the Google Cloud console, set a spend cap on Cloud Run for both projects. It is the only real limit on the cost.
TEXT
if [ -n "$MISSING" ]; then
	printf '\nThese secrets have no value yet. Run the script again to add them:\n%s' "$MISSING"
fi
