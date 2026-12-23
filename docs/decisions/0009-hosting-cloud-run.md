# 0009. Hosting: a container on Cloud Run

- Date: 2026-12-02
- Status: Accepted, confirmed 2026-12-24 (see Amendment)

## Context
Heroku is gone and the budget is $0. Options compared, using 2026 prices that need checking on official pages in M5:
- **Render free tier**: sleeps after 15 minutes idle and takes 30–50 seconds to wake. Always-on costs $7 a month.
- **Railway**: the Hobby plan is $5 a month, with no real free tier.
- **Fly.io**: pay as you go, with a card required. The smallest machine is about $2 a month.
- **Cloud Run**: an always-free tier of about 2 million requests a month. It scales to zero, with cold starts of about
  1–2 seconds.
- **Static frontend plus serverless functions**: would mean restructuring the API.

## Decision
Package the app as one container and run it on Cloud Run's free tier, with a $1 budget alert. The final host is
confirmed in M5; the database is chosen in M3.

## Consequences
- This needs a Google Cloud account with billing enabled, which means a card. The user approves it and sets it up
  manually in M5.
- The container can move to any of the alternatives.
- PR previews can run as tagged revisions at no extra cost.
- There's no Docker on the local machine, so images are built in CI.

Note, 2026-12-03: [ADR 0021](0021-database-mongodb.md) keeps MongoDB on the Atlas free tier. M5 picks a Google Cloud
region where Atlas offers its free tier, close to the Cloud Run region and to EU users.

## Amendment (2026-12-24): confirmed and built in M5
The app runs on Cloud Run in `europe-west1`, with MongoDB Atlas free clusters in the same region (epic
[#29](https://github.com/Sebsterio/protocool/issues/29)).

- **Two Google projects,** production and previews, each with its own cluster: preview code runs before it is reviewed.
  `scripts/setup-gcp.sh` creates everything in them, and the user runs it in Cloud Shell. No agent has Google credentials.
- **One instance at most,** because the rate limits are counted in its memory ([0038](0038-account-limits.md)).
- **Cost:** a budget alert at 1 a month in the billing account's currency, and spend caps on Cloud Run set by the user
  (£10 a month for production, £5 for previews). The bucket for backups and an image store over 0.5 GB cost cents.
- **The Google trial ends** around 2027-03-23. Without an upgrade before then, everything on Google Cloud stops and is
  deleted later ([#331](https://github.com/Sebsterio/protocool/issues/331)).
- **Cold start:** 4.6 s to the first byte of `/api/health` after 18 idle minutes, and 0.25 s once warm. That is one reading,
  taken from the user's PC on 2026-12-23 with version `2f94a69`. An instance that always runs would avoid it, but costs
  money.
- **Backups:** a daily `mongodump` into a private bucket, kept for 30 days. The user reported the restore test as done.
- **Alerts:** the setup script creates email alerts for app errors and failed backups. In the user's test no email came.
  The user chose not to look into it until the app has real users, so **don't rely on them**.

**It may move.** The user expects to change the cloud provider once there are real users. The image and the database carry
over. Tied to Google are `setup-gcp.sh`, `restore-test.sh` and `clean-previews.mjs` in `scripts/`, the release and
preview workflows, CI's `publish` job, the upload in `backup/backup.mjs`, and the names of the log's fields
(`server/logger.ts`). So keep new work on these small.
