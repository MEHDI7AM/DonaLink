# Backup and restore

Status: the scripts passed on a local PostgreSQL 16 test (19 Dec 2026). On 20 Dec 2026 the owner ran them against the
live Neon database and restored into a local PostgreSQL 18: 119 KB dump, checksum verified, 30 tables and 3 migrations
matched, `pg_trgm` and the reservation trigger present, one administrator account. That run exposed two bugs (a checksum
file that carried a path, and Windows line ends in the manifest); both are fixed in this revision and covered by tests.

## What protects what

| Data | Protected by | Limit |
|---|---|---|
| Database, last hours | Neon history ("instant restore" / branch from a timestamp) | Free plan: **6 hours**, capped at 1 GB of history. Paid plans: 1 day by default, up to 7 (Launch) or 30 days (Scale). Source: neon.com/docs/introduction/restore-window, read 19 Dec 2026. |
| Database, anything older | **Logical dumps made with `scripts/backup-db.sh`**, stored by you | Only as recent as your last dump. |
| Photos | Vercel Blob (planned, Stage 1) | Designed for high durability, but a deleted or overwritten photo is **not recoverable**, and Blob data is **not in the database dump**. A photo backup script comes with the Blob migration. |
| Code | Git | Keep the repository on a host you control. |

Neon's free plan also allows one manual snapshot and no backup schedule. If a mistake is noticed after 6 hours, a dump is the
only way back, so **dumps are not optional on the Free plan**.

## Taking a backup

1. Get the **direct** connection string: Neon console → Connect → untick *Connection pooling*. A host containing
   `-pooler` is refused by the script.
2. Use a `pg_dump` whose major version is **at least** the server's (`SHOW server_version;`). The script checks this.
3. Run:

   ```bash
   BACKUP_DATABASE_URL='postgres://…direct…' scripts/backup-db.sh ./backups
   ```

   It only reads from the database (read-only session). It writes three files: `.dump`, `.dump.sha256`, `.manifest.txt`
   (the applied migrations and the row count of every table, read once before and once after the dump). `./backups` is
   git-ignored. If a table changed while the backup ran, the script says so; that is normal on a live site, and the restore
   check accepts any count between the two readings. For a clean comparison, run backups at a quiet hour.
   If the script fails part-way it deletes its partial files, so an unfinished dump can never be mistaken for a good one.
4. **Prove the backup is restorable** — on your computer, never on production:

   ```bash
   RESTORE_TEST_ADMIN_URL='postgres://postgres@localhost:5432/postgres' scripts/restore-verify.sh backups/donalink-<stamp>.dump
   ```

   It creates a throw-away local database and restores into it. It then checks, in this order: the file's SHA-256 (only the
   hash in the `.sha256` file is used, never a path inside it); that your `pg_restore` is at least as new as the `pg_dump`
   that wrote the file; that every table's row count and all applied migrations match the manifest; and that `pg_trgm`, the
   reservation trigger and the `schema_migrations` table exist. Finally it drops the throw-away database. It refuses
   non-local servers and hosted-looking URLs.

   Exit codes: `0` passed, `1` a check failed, `2` bad usage or unsafe target, `3` tool version problem, `4` damaged file.

**When:** before every production migration or deployment that changes data; after each stage of this project; and at
least monthly. Run the restore check at least once per month too — a backup that was never restored is a hope, not a backup.

## Windows and macOS

- Run the scripts in **Git Bash** or **WSL**. The repository's `.gitattributes` keeps `*.sh` files on Unix line endings;
  a script with Windows line ends fails with `\r: command not found`.
- The scripts tolerate Windows line ends in tool output and use `sha256sum` or, if missing, `shasum -a 256` (macOS).
- Your connection string is visible to other users of the same computer in the process list while a script runs. On a
  shared machine, put the password in `~/.pgpass` (or `PGPASSWORD`) instead of in the URL.

## Handling the dumps (they contain personal data)

- When the backup script creates the output directory, it is private to your user (mode 700, files 600). A directory that already exists keeps its own permissions, so check it.
- Keep them **off the server and off the repository**, encrypted (for example `gpg --symmetric --cipher-algo AES256 file.dump`
  or `age`), readable only by the people who administer the platform.
- Delete old dumps. Suggested retention: 30 days, so that a user's erasure request is honoured within a month everywhere.
- **Erased accounts come back when an older dump is restored.** After any restore, re-run the erasure for every account that
  was erased since the dump was taken. (An erasure log does not exist yet; adding one is part of the audit-trail work.)

## Restoring (never overwrite production in place)

1. Decide what went wrong and when. If it was less than 6 hours ago, prefer Neon: create a **branch from a timestamp** just
   before the incident (`neon branches create --name recovery --parent <ISO time>`, or the console) and inspect it. A branch
   counts toward the plan's branch limit.
2. Otherwise create a **new** Neon project (or branch) and an empty database, then:

   ```bash
   pg_restore --no-owner --no-privileges --exit-on-error --dbname='postgres://…direct URL of the NEW database…' backups/donalink-<stamp>.dump
   npm run db:migrate        # forward-only: applies any migration newer than the dump
   ```
3. Check the restored copy: sign in as an administrator, compare row counts with the `.manifest.txt`.
4. Only then switch production: change `DATABASE_URL` in the Vercel project to the new database and redeploy. **This step
   changes production and needs the owner's explicit approval.** Keep the old database untouched for at least a week.
5. Restore photos separately if they were affected (after Stage 1).

Neon's "instant restore" overwrites the chosen branch (it keeps its previous state in an automatic backup branch). It is fine
as a last resort, but the new-branch route above is safer because nothing is overwritten.

## First run on Neon

Done by the owner on 20 Dec 2026 (see Status). To repeat it:

1. Run the backup yourself with your own connection string (never paste it into a chat).
2. Run `SHOW server_version;` on Neon and make sure your local `pg_dump` is the same major version or newer.
3. Run `scripts/backup-db.sh`, then `scripts/restore-verify.sh` locally. Expected result: `RESTORE CHECK PASSED`.

## Known limits

- Tested on PostgreSQL 16 (sandbox) and, by the owner, on Neon with a local PostgreSQL 18. A dump from a newer server may
  not restore into an older local server; the script warns about this.
- The restore check needs a local server whose address is `127.0.0.1`, `::1` or a Unix socket. A database inside Docker,
  reached through a bridge address, is refused on purpose.
- `--no-owner --no-privileges` means roles and grants are not part of the dump (they are not needed: the application
  connects with one role). Extensions are recreated by `pg_restore` (`pg_trgm`); the restore check verifies it is present.
- Large databases: the manifest counts rows with exact `count(*)`, which is fine for thousands of rows and slow for millions.
