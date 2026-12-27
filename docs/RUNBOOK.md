# Runbook

What the owner does when something happens in production. Set-up and replacing a wrong secret:
the header of [setup-gcp.sh](../scripts/setup-gcp.sh). Restoring a backup: the header of
[restore-test.sh](../scripts/restore-test.sh). Releases and going back: [README](../README.md#releases).

`<project>` is the production project's id. The database steps need an Atlas user with `readWrite` on `protocool` (make a
temporary one, and delete it afterwards) and mongosh. In Cloud Shell, this asks for the password:
`docker run --rm -it mongo:8 mongosh "mongodb+srv://<host>/protocool" --username <temporary user>`

## The app is down, or an alert came
Nothing checks from outside whether the app answers: `scripts/setup-gcp.sh` creates no uptime check.
1. Open `<app>/api/health`. A 200 means that the server runs and reaches the database.
2. Look at the errors: Google Cloud console, Error Reporting, or
   `gcloud run services logs read protocool --project=<project> --region=europe-west1 --limit=100`.
3. Did it start with a release? Then release the version before it, which the release's summary names. Look for the cause
   afterwards.
4. "Database unavailable" or 503: look at the cluster in Atlas (paused, full, or its password was changed).

**"A backup failed", or `Backup watch` is red:** the reason is in the logs of the Cloud Run job `backup`. Then run it by
hand: `gcloud run jobs execute backup --project=<project> --region=europe-west1 --wait`. If it works, check that Cloud
Scheduler's job `backup` isn't paused. Backups are deleted after 30 days, so don't leave it.

**"Logical Size" from Atlas:** the free database is getting full. When it is, every write fails, so nobody can sign
up, log in or sync; what people enter stays on their devices. See in Atlas (Collections) which collection grows. The
accounts that hold the most: `db.syncCounters.find().sort({ bytes: -1 }).limit(10)`. If the growth is real use, the way out is a larger cluster, which costs money.

## Turn off publishing or sign-ups
Without a release, for example when someone floods the library or makes accounts by the hundred. In Atlas (Browse
Collections), open `protocool`, then `switches`, and set `publishing` or `signUp` of the document `current` to `false`.
Or in mongosh:
```js
db.switches.updateOne({ _id: "current" }, { $set: { publishing: false } }, { upsert: true })
```
It works within half a minute, and the app then says that it is paused. Reading the library, logging in and syncing go on.
Set it to `true` to turn it on again: any other value counts as off. The server's log says "The switches have changed" when it next needs
them, so after someone has tried to publish or sign up.

## Take down a published protocol
Its author can unpublish it (P-36). To do it for them, find it by its name, look at what comes back, then delete that one by its id:
```js
db.publicProtocols.find({ name: "<name>" }, { name: 1, author: 1, authorId: 1 })
db.publicProtocols.deleteOne({ _id: ObjectId("<id>") })
```
The list can show it for up to two minutes more, and someone who has just opened it can see it for a minute. Copies that people have saved stay on their devices.

## Give an account another tier
A tier sets what an account may store and publish (`TIERS` in `server/limits.ts`). Accounts without one are `standard`. In
Atlas (Browse Collections), open `protocool`, then `user`, find the account by its email address and add the field `tier`
with the text `unlimited`. Or in mongosh, with the address in lower case:
```js
db.user.updateOne({ email: "<address>" }, { $set: { tier: "unlimited" } })
```
It holds from the next request. A misspelt name gives the standard limits. To undo it, remove the field: what the account has
stays, but it can't add more while it is over a limit. Never write in the repo or on GitHub which accounts have a tier.

## A secret has leaked
- **`better-auth-secret`:** add a new version, then release the current commit again, so that the server reads it. Everyone
  has to log in again. Nothing else is lost.
  `openssl rand -base64 32 | tr -d '\n' | gcloud secrets versions add better-auth-secret --project=<project> --data-file=-`
- **A database password** (`mongo-uri` or `mongo-uri-backup`): change the user's password in Atlas, destroy the old version
  of the secret and run `scripts/setup-gcp.sh` again, which asks for the new address. For `mongo-uri`, also release the
  current commit again. Until then the app has no database.
- **`resend-api-key`** (sends the emails): make a new key in Resend, with **Sending access** for the domain. Add it as a new
  version and release the current commit again. Send yourself an email from the app, and once it has arrived, delete the old
  key in Resend. Never disable or destroy the newest version, because the app starts with that one and is down without it.
  After a wrong key, add the right one as another version. A server that starts takes the newest one, also before a release.
  `read -rsp "Key: " key; printf %s "$key" | gcloud secrets versions add resend-api-key --project=protocool-production --data-file=-; unset key`

## A user asks for something
Requests come to the address in the [privacy policy](../client/src/containers/privacy/privacy.page.tsx). Answer within a month.
- **First, make sure that the account is theirs.** The request must come from the account's address, and that address must be
  confirmed: `db.user.findOne({ email: "<address>" }, { emailVerified: 1, name: 1 })`, in lower case. A sender can be
  forged, so write to that address yourself and go on once they have answered. From another address, or when it isn't
  confirmed, ask them to log in, confirm the address and write again. If they can't, change and hand out nothing.
- **Deletion:** they can do it on the Account page, with their password. Without the password they first set a new one
  with **Forgot your password?**, which needs a confirmed address. Don't delete an account by hand: the app removes all its
  parts together.
- **A copy of their data:** there is no export yet. In mongosh, with the `_id` that the first command shows:
  ```js
  (function (userId) {
    const all = (name, filter = { userId }) => db[name].find(filter).toArray()
    return EJSON.stringify({
      account: db.user.findOne({ _id: userId }, { name: 1, email: 1, emailVerified: 1, createdAt: 1 }),
      protocols: all("protocols"), entries: all("entries"), settings: all("settings"),
      archivedTargets: all("archivedTargets"), published: all("publicProtocols", { authorId: userId }),
      publications: all("publishCounters"),
      logins: db.session.find({ userId }, { _id: 0, createdAt: 1, expiresAt: 1 }).toArray(),
    }, null, 2)
  })(ObjectId("<id>"))
  ```
  Send it to the confirmed address, and delete your own copy afterwards.
- **A wrong name** (1 to 100 readable characters, because a longer one breaks the library): `db.user.updateOne({ _id: ObjectId("<id>") }, { $set: { name: "<name>" } })`. What they have published
  keeps the old one: `db.publicProtocols.updateMany({ authorId: ObjectId("<id>") }, { $set: { author: "<name>" } })`.
- **Another email address:** once they have answered from both addresses, and the new one isn't in use, in lower case:
  `db.user.updateOne({ _id: ObjectId("<id>") }, { $set: { email: "<new>", emailVerified: false } })`. They log in with it and
  confirm it on the Account page.
- **A published protocol:** see "Take down a published protocol" above.
- **"I can't log in since the restore":** look for their address, in lower case, in the database:
  `db.user.findOne({ email: "<address>" })`. If you have changed their address by hand since the backup, and the restore
  didn't keep the accounts, look for the old one and change it again.
  - **It is there, with a `createdAt` from before the backup:** their newest password works if the restore kept the
    accounts (step 4 of [restore-test.sh](../scripts/restore-test.sh)). Otherwise the one from the backup does, or none, if
    they have replaced it since. With `emailVerified: true` they set a new one with **Forgot your password?**. Without it
    there is no way in, and only a device that still has the data helps, as below.
  - **It isn't, or its `createdAt` is after the restore** (they have signed up again): the account they had was made after
    the backup, so it is gone. A device on which they haven't logged out still has the data. On its Account page,
    **Continue as guest** makes it usable there. They must not agree to delete it, which signing up or logging in to a new
    account on that device asks for. It can't be moved into a new account yet
    ([#439](https://github.com/Sebsterio/protocool/issues/439)).
