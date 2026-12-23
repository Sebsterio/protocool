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
# database addresses and shows nothing you type. It can be run again: it skips what exists, and asks again for a
# secret that has no value yet. It never changes a secret that has one.
#
# Not here: the spend caps (Google Cloud console), and the backup job with its schedule (#29, step 11).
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
# The numeric id of Sebsterio/protocool on GitHub: it survives a rename, and nobody else can ever get it
GITHUB_REPO_ID=270023622
# Google's sample page: it holds the service's place until the first release
PLACEHOLDER=us-docker.pkg.dev/cloudrun/container/hello
export CLOUDSDK_CORE_DISABLE_PROMPTS=1

step() { printf '\n== %s\n' "$*"; }
exists() { "$@" >/dev/null 2>&1; }
# A new project, API or identity can take a few minutes to be known everywhere
retry() {
	local attempt
	for attempt in 1 2 3 4 5 6; do
		"$@" >/dev/null && return
		echo "   not ready yet (attempt $attempt of 6), waiting 20 seconds"
		sleep 20
	done
	echo "Failed: ${*:1:5} ..." >&2
	return 1
}
account() { echo "$2@$1.iam.gserviceaccount.com"; }

create_project() { # project, APIs...
	local project=$1
	shift
	step "Project $project"
	exists gcloud projects describe "$project" || gcloud projects create "$project"
	gcloud billing projects link "$project" --billing-account="$BILLING" >/dev/null
	retry gcloud services enable "$@" --project="$project"
}

create_account() { # project, name, description
	exists gcloud iam service-accounts describe "$(account "$1" "$2")" --project="$1" ||
		retry gcloud iam service-accounts create "$2" --project="$1" --description="$3"
}

# Lets GitHub Actions act as a service account, without a stored key, when the condition holds for the workflow run
trust_github() { # project, pool, condition, service account's name
	local project=$1 pool=$2 condition=$3 name=$4 number
	number=$(gcloud projects describe "$project" --format="value(projectNumber)")
	exists gcloud iam workload-identity-pools describe "$pool" --project="$project" --location=global ||
		retry gcloud iam workload-identity-pools create "$pool" --project="$project" --location=global
	exists gcloud iam workload-identity-pools providers describe github --project="$project" --location=global \
		--workload-identity-pool="$pool" ||
		retry gcloud iam workload-identity-pools providers create-oidc github --project="$project" --location=global \
			--workload-identity-pool="$pool" \
			--issuer-uri="https://token.actions.githubusercontent.com" \
			--attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
			--attribute-condition="assertion.repository_id == '$GITHUB_REPO_ID'$condition"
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

has_value() { [ -n "$(gcloud secrets versions list "$2" --project="$1" --limit=1 --format="value(name)")" ]; }

generate_secret() { # project, secret
	has_value "$1" "$2" ||
		openssl rand -base64 32 | tr -d '\n' | gcloud secrets versions add "$2" --project="$1" --data-file=- >/dev/null
}

ask_secret() { # project, secret, question
	local value
	has_value "$1" "$2" && return
	while true; do
		read -rsp "$3 (not shown; Enter to skip for now): " value
		echo
		case $value in
		"") MISSING+="  $2 in $1"$'\n' && return ;;
		mongodb+srv://*) break ;;
		*) echo "That isn't an address that starts with mongodb+srv://" ;;
		esac
	done
	printf %s "$value" | gcloud secrets versions add "$2" --project="$1" --data-file=- >/dev/null
}

# The service exists before the first release, so that the deployer needs rights to this service only, and none to
# make a service public.
create_service() { # project, the service account that deploys
	exists gcloud run services describe "$SERVICE" --project="$1" --region="$REGION" ||
		retry gcloud run deploy "$SERVICE" --project="$1" --region="$REGION" --image="$PLACEHOLDER" \
			--service-account="$(account "$1" app)" --max-instances=1 --no-invoker-iam-check
	retry gcloud run services add-iam-policy-binding "$SERVICE" --project="$1" --region="$REGION" \
		--member="serviceAccount:$(account "$1" "$2")" --role=roles/run.developer
	retry gcloud iam service-accounts add-iam-policy-binding "$(account "$1" app)" --project="$1" \
		--member="serviceAccount:$(account "$1" "$2")" --role=roles/iam.serviceAccountUser
}

SUMMARY="" MISSING=""
APIS=(run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com iam.googleapis.com
	iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com)

# ---------------- Production ----------------

create_project "$PROD" "${APIS[@]}" storage.googleapis.com cloudscheduler.googleapis.com billingbudgets.googleapis.com

step "Production: identities"
create_account "$PROD" app "Runs the app"
create_account "$PROD" backup "Runs the daily backup"
create_account "$PROD" image-builder "GitHub Actions: stores the images built from main"
create_account "$PROD" releaser "GitHub Actions: deploys an approved release"
trust_github "$PROD" main-builds " && assertion.event_name == 'push' && assertion.ref == 'refs/heads/main'" image-builder
# GitHub adds `environment` once the user has approved the run
trust_github "$PROD" releases " && assertion.environment == 'production' && assertion.ref == 'refs/heads/main'" releaser

step "Production: images"
create_registry "$PROD" 30 10
allow_registry "$PROD" image-builder roles/artifactregistry.writer
allow_registry "$PROD" releaser roles/artifactregistry.reader

step "Production: backups"
BUCKET="gs://$PROD-backups"
if ! exists gcloud storage buckets describe "$BUCKET"; then
	lifecycle=$(mktemp)
	echo '{"rule": [{"action": {"type": "Delete"}, "condition": {"age": 30}}]}' >"$lifecycle"
	retry gcloud storage buckets create "$BUCKET" --project="$PROD" --location="$REGION" \
		--uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0 --lifecycle-file="$lifecycle"
	rm "$lifecycle"
fi
# It can add a backup, but not read, replace or delete one
retry gcloud storage buckets add-iam-policy-binding "$BUCKET" \
	--member="serviceAccount:$(account "$PROD" backup)" --role=roles/storage.objectCreator

step "Production: secrets"
create_secret "$PROD" better-auth-secret app
create_secret "$PROD" mongo-uri app
create_secret "$PROD" mongo-uri-backup backup
generate_secret "$PROD" better-auth-secret
ask_secret "$PROD" mongo-uri "Production database address, for the app's user"
ask_secret "$PROD" mongo-uri-backup "Production database address, for the read-only backup user"

step "Production: service"
create_service "$PROD" releaser

# ----------------- Previews -----------------

create_project "$PREVIEWS" "${APIS[@]}"

step "Previews: identities"
create_account "$PREVIEWS" app "Runs the previews"
create_account "$PREVIEWS" previewer "GitHub Actions: builds, deploys and removes previews"
# Any workflow of the repository, so also one that a pull request changes. That is why previews have their own project.
# Pull requests from forks get no token from GitHub.
trust_github "$PREVIEWS" previews "" previewer

step "Previews: images"
create_registry "$PREVIEWS" 14 3
allow_registry "$PREVIEWS" previewer roles/artifactregistry.writer

step "Previews: secrets"
create_secret "$PREVIEWS" better-auth-secret app
create_secret "$PREVIEWS" mongo-uri app
generate_secret "$PREVIEWS" better-auth-secret
ask_secret "$PREVIEWS" mongo-uri "Previews database address"

step "Previews: service"
create_service "$PREVIEWS" previewer

# ------------------ Budget ------------------

step "Budget alert"
BUDGET="Protocool monthly"
if [ -z "$(gcloud billing budgets list --billing-account="$BILLING" --billing-project="$PROD" \
	--filter="displayName='$BUDGET'" --format="value(name)")" ]; then
	# 1 in the billing account's own currency. It only sends emails.
	retry gcloud billing budgets create --billing-account="$BILLING" --billing-project="$PROD" \
		--display-name="$BUDGET" --budget-amount=1 --calendar-period=month \
		--threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
fi

step "Done. For the GitHub workflows (none of this is secret):"
echo "$SUMMARY"
for project in "$PROD" "$PREVIEWS"; do
	gcloud run services describe "$SERVICE" --project="$project" --region="$REGION" --format="value(status.url)"
done
if [ -n "$MISSING" ]; then
	printf '\nThese secrets have no value yet. Run the script again to add them:\n%s' "$MISSING"
fi
