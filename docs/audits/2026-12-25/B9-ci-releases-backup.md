# B9 · CI, releases, hosting setup, backup, dependencies and agent guardrails

The path to production is sound. A commit gets an image only after every CI job has passed on `main`, and Google
accepts a release only from the approved `production` environment. The backup and the restore work: both were run for
real here, including the steps to "restore for real" with the new one from #408. The largest risk is that backups can
stop without anyone noticing, and then all disappear within 30 days. The other findings are small.

## Findings

### B9-01 · Backups can stop unnoticed, and 30 days later none are left
**Medium · Read only · M**

The bucket deletes every backup after 30 days, whether or not newer ones exist (`scripts/setup-gcp.sh:315`). The only
warning is an alert email, and in the owner's test no email came. ADR 0009 says "don't rely on them"
(`docs/decisions/0009-hosting-cloud-run.md`, amendment). The README adds that nothing notices a schedule that is
paused or deleted (`README.md`, Alerts). So a changed password for the backup user, for example, ends in an empty
bucket.

This was accepted "until the app has real users". But no open issue tracks it, and the issue for the v1 release (#31)
doesn't mention it, so it can easily go public like this.

**How checked:** read the script, the ADR, the README and the titles of all open issues. The hosted project was not
looked at, so whether backups run today is unknown.

**Fix:** open an issue that blocks v1. A daily GitHub workflow that fails when the newest backup is over two days old
would not depend on Google's emails: GitHub reports the failed run itself. It needs an identity that may only list the
bucket. GitHub switches such schedules off after 60 days without activity in a public repository, so it needs a look
in quiet times, or an outside service that expects a daily signal.

### B9-02 · After a restore, sessions that were signed out work again
**Low · Reproduced · S**

The backup holds the `session` collection, and the restore brings it back. Someone who signed out on a lost or shared
device after the backup is signed in there again, until the session expires (7 days). The header of
`scripts/restore-test.sh:24-27` lists what a restore loses and brings back, but not this.

**How checked:** a second session of an account signed out after the backup and got 401 from `/api/sync`. After steps
2 to 6 of the script's header, the same cookie read all the account's data again.

**Fix:** in step 5, also delete the collection `session`. Everyone then signs in once more. First check what the
client does with unsent changes when its session is gone.

### B9-03 · A pull request that moves code into `docs/`, or renames it to `.md`, skips every test
**Low · Reproduced · S**

The `changes` job lists files with `git diff --name-only` (`.github/workflows/ci.yml:68`). For a rename, git shows
only the new name. So a pull request that moves `client/util.ts` to `docs/util.ts` counts as docs only. Build, tests,
lint and typecheck are skipped, and `ci-pass` is green, even if other code still imports the file.

It can't reach production: the push to `main` runs everything, and `publish` waits for that. But `main` is then
broken.

**How checked:** ran the job's own lines on a merge commit with two such renames: `code=false`. With `--no-renames` it
gives `code=true`.

**Fix:** `git diff --name-only --no-renames HEAD^1 HEAD`.

### B9-04 · One in twelve CI runs on `main` fails, and those commits have no image
**Low · Read only · S**

Of the last 100 runs for a push to `main`, 86 passed, 8 failed and 6 were cancelled (all 6 on 23 December). Seven of
the failures are in the `test` job, one is #356. Three were in the last night. None was rerun, so none of those
commits can be released or gone back to. `release.yml` says so clearly, but only at the moment someone needs it.

Two causes seen in the logs, both fixed since by #415, which is part of the audited revision:
- `client/test/component/dialogs.test.jsx:137` ("A-22: Back closes only the dialog, and the page stays") failed in two
  of the three newest.
- In the newest, a timer ran after the test's page was gone: "window is not defined", from
  `client/src/containers/tracker/components/quick-bar/quick-bar.tsx:65`, while `transfer.test.jsx` ran.

**How checked:** GitHub's list of runs and jobs, and the logs of the three newest failures. The tests were not rerun.

**Fix:** rerun a failed run on `main` when it was chance (all jobs: the image that `publish` needs is kept for one day
only, `ci.yml:270`). [B8](B8-tests.md) lists the causes that are still open.

### B9-05 · A backup made while someone syncs can hold records that are newer than their counter
**Low · Reproduced · S**

`backup/backup.mjs:5-6` says that a write during the dump can be in one collection and not in another. For sync this
means: the restored revision counter can be lower than the revisions of the restored records. A device that then pulls
from the start gets a cursor above the counter. It fetches everything again at each sync, and once another device has
raised the counter past that cursor, it misses the changes in between for good.

Deleting `syncEpochs` (step 5) hides this in most cases, because known devices send everything again and so raise the
counter first. It remains for someone who signs in on a new or cleared device after the restore.

**How checked:** 10 dumps during constant syncing by one device: 1 had a counter below the highest record. With a
counter set 50 below the records and a new epoch, a fresh device got 49 of another device's 100 new entries.

**Fix:** one more line in step 5 that sets each `syncCounters.rev` to at least the highest `rev` of the user's
records.

### B9-06 · The setup script accepts the production database for previews when it is run a second time
**Low · Reproduced · S**

`ask_secret` refuses the production host for previews by comparing it with `PRODUCTION_HOST`, which is set only when
the production address is typed in the same run (`scripts/setup-gcp.sh:152`, `177-181`). The script offers to skip an
address and add it in a later run. In that run the variable is empty, so the check passes. Preview code, which nobody
has reviewed, would then have write access to the production cluster.

**How checked:** ran the function as it is, with a stand-in for `gcloud`. First run: refused. Second run, with the
production secret already stored: "Stored".

**Fix:** when the production secret has a value, read its host from Secret Manager, or refuse to go on without it.

### B9-07 · Claude may merge the scripts that the owner runs with full rights to Google Cloud
**Low · Reproduced · S (the owner's decision)**

ADR 0011 leaves `.github/**` and similar files to the owner. It doesn't name `scripts/setup-gcp.sh` and
`scripts/restore-test.sh`, which the owner runs in Cloud Shell as the owner of both projects, straight from `main`.
Nor `scripts/clean-previews.mjs`, which CI runs with the previews' credentials, nor `scripts/vitest.mjs`,
`vitest.config.mjs` and the scripts in `package.json`, which decide what "the tests passed" means. A reviewer agent
has to approve these, but no person sees them before they run.

**How checked:** gave the guard hook a pull request with exactly these files, through its test fixture: allowed.

**Fix:** add at least the two Cloud Shell scripts to the owner's list, in the ADR and in `userMerges`
(`.claude/hooks/guard.mjs`).

### B9-08 · The planned routine for dependency updates doesn't exist
**Low · Read only · S**

The roadmap promises "a weekly scheduled cloud task that produces a dependency and security digest, and Dependabot
version updates after M4" (`docs/ROADMAP.md:116`). There is no `.github/dependabot.yml`, CI doesn't run `npm audit`,
and Dependabot's security pull requests are off. Dependabot's alerts were turned on in M0 (`docs/LOG.md:35-36`);
whether they still are couldn't be read. With users, a hole in `better-auth` or `express` should not depend on someone
looking.

Today's state is good: `npm audit` finds nothing in what production runs, and 4 moderate findings in build tools
(`glob` and `minimatch`, through `vite-plugin-pwa`). Two direct dependencies are old: `dotenv` 8.6.0 (2021, latest 18)
and `concurrently` 3.6.1 (2018, latest 10). `dotenv` needs its own type file because of that (`server/dotenv.d.ts:1`),
and Node's built-in `process.loadEnvFile()` could replace it.

**Fix:** a `dependabot.yml` with one grouped pull request a month, plus security updates.

### B9-09 · The one command that restores production is not written out
**Low · Reproduced · S**

Step 4 in `scripts/restore-test.sh:17-19` says to run `mongorestore` "with this same image", the backup file and a
`--config` file. By then the script has deleted its copy of the backup (`:52-56`), and the container runs as another
user, who must be able to read both files. That has to be worked out during an outage.

**How checked:** did all six steps against a local MongoDB with separate users. This command worked (here also with
`--network=host`, to reach the local database), with `folder` readable by everyone (755, files 644) and `config.yaml`
holding `uri: "<address of the temporary user>"`:

`docker run --rm --volume="$folder:/backup:ro" protocool-backup mongorestore --config=/backup/config.yaml`
`--archive=/backup/backup --gzip --drop --stopOnError`

**Fix:** put the download and this command into the header. Also say that while the app's user is read-only, session
checks and pushes answer 500.

## Checked and sound

**The rehearsal.** Real: the unchanged `restore-test.sh`, `backup.mjs`, MongoDB 8 in Docker with a read-only backup
user and a `readWrite` user, `mongodump` and `mongorestore` 100.20.1 from the file that the Dockerfile pins, and the
app. Stand-ins: `gcloud` and the bucket (a local folder), Google's token server, and the backup image's base, because
Debian's servers can't be reached from here.
- `restore-test.sh` passed: 613 documents in 12 collections, with all indexes, and it removed its database and files.
- The full restore passed: the same counts, all unique indexes there, a new epoch, and the app worked again without a
  restart. `readWrite` on `protocool` is enough for the temporary user.
- `scripts/backup-smoke.mjs` passed too: a refused login, an empty database and a broken dump all fail and store
  nothing.

**CI and releases**
- `ci-pass` fails on any failed, cancelled or unexpectedly skipped job. No code imports from `docs/` or `.md` files.
- The ruleset on `main` has no bypass, needs `ci-pass` from GitHub Actions itself, and blocks force pushes and
  deletion.
- Input from outside reaches the workflows' scripts only through variables. Jobs have narrow permissions, and
  third-party actions are pinned to a commit. GitHub's own actions are pinned to a version only (#335).
- Forks get no preview and no Google sign-in. Production's identities need a push to `main`, or the `production`
  environment on `main`. The backup's identity can add files, but not read or delete them.
- A release switches back when a check fails or it is cancelled after the switch. Missing old images: #327.
- The daily removal of old previews ran and passed on 24 December.

**Image:** built from the unchanged Dockerfile (its base got this sandbox's network certificate), and
`image-smoke.mjs` passed. It runs without root and holds only server, shared and client build files. Decoy secret
files stayed out.

**Dependencies:** everything comes from npm's registry with checksums. The production image has only MIT, ISC, BSD and
Apache-2.0 packages, which fit an MIT app.

**Guard hook:** blocked releases, approvals, API writes, pushes to `main` and reading `.env` in the sample. New gaps:
`git push origin :` and wildcard pushes pass, but the ruleset stops them.

## Not checked
- Anything hosted: the real bucket, schedule, alerts, permissions, spend caps, and Atlas's own limits and roles.
- GitHub's settings for the `production` environment, Actions and Dependabot alerts: no access from here.
- The backup image on its real Debian base. CI builds and tests that one.
- Why the alert email didn't come. The filter and channel in the script look right.
- How long a restore takes with real amounts of data.
