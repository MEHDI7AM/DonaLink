#!/usr/bin/env bash
#
# Logical backup of the DonaLink database (read-only: it never changes the database).
#
#   BACKUP_DATABASE_URL="postgres://…direct (unpooled) connection string…" scripts/backup-db.sh [output-dir]
#
# Produces, in the output directory (default ./backups, which is git-ignored):
#   donalink-<UTC timestamp>.dump         pg_dump custom format (restorable with pg_restore)
#   donalink-<UTC timestamp>.dump.sha256  checksum of the dump ("<hash>  <file name>")
#   donalink-<UTC timestamp>.manifest.txt applied migrations + the row count of every table, used by restore-verify.sh
#
# Row counts are read before AND after the dump. On a live site a few rows can change in between; the manifest
# keeps both numbers and restore-verify.sh accepts anything in that range.
#
# The dump contains personal data. Treat it like the database itself: store it encrypted, off the server,
# restrict access and delete old copies (see docs/BACKUP_RESTORE.md). Photos are NOT in the dump.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/backup-lib.sh
source "$HERE/backup-lib.sh"

URL="${BACKUP_DATABASE_URL:-${DATABASE_URL_UNPOOLED:-}}"
OUT_DIR="${1:-./backups}"

if [[ -z "$URL" ]]; then
  echo "Set BACKUP_DATABASE_URL to the DIRECT (non-pooled) connection string. DATABASE_URL is deliberately not used by default." >&2
  exit 2
fi
if [[ "$URL" == *"-pooler"* ]]; then
  echo "Refusing: this looks like a pooled Neon connection string (host contains '-pooler'). Use the direct one (Neon console > Connect > untick 'Connection pooling')." >&2
  exit 2
fi
for tool in pg_dump pg_restore psql awk tr sed; do command -v "$tool" >/dev/null 2>&1 || { echo "Missing tool: $tool" >&2; exit 2; }; done
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || { echo "Missing tool: sha256sum (or shasum)" >&2; exit 2; }

# Every statement below runs in a read-only session, as a second safety net.
export PGOPTIONS="-c default_transaction_read_only=on"

server_num="$(psql_q "$URL" 'SHOW server_version_num')"
server_major=$(( server_num / 10000 ))
client_major="$(major_of "$(pg_dump --version | strip_cr)")"
if (( client_major < server_major )); then
  echo "pg_dump is version $client_major but the server is version $server_major. Install a pg_dump >= $server_major (a dump from an older client can fail or be incomplete)." >&2
  exit 3
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
# Everything written from here on is private to the current user, including the output directory itself when this
# script creates it (mode 700, files 600). A directory that already exists keeps its own permissions.
umask 077
mkdir -p "$OUT_DIR"
name="donalink-$stamp"
base="$OUT_DIR/$name"

# If anything fails, do not leave a half-written dump behind that could be mistaken for a good one.
finished=0
cleanup() {
  if (( finished == 0 )); then
    rm -f "$base.dump" "$base.dump.sha256" "$base.manifest.txt"
    echo "The backup did not finish; partial files were removed." >&2
  fi
}
trap cleanup EXIT

echo "Server PostgreSQL $server_major, pg_dump $client_major. Writing $base.dump …"
counts_before="$(row_counts "$URL")"
# --no-owner/--no-privileges: the dump restores into a different project/role without role errors.
pg_dump "$URL" --format=custom --no-owner --no-privileges --file="$base.dump"
counts_after="$(row_counts "$URL")"
pg_restore --list "$base.dump" >/dev/null   # the archive must at least be readable

hash="$(sha256_of "$base.dump")"
printf '%s  %s\n' "$hash" "$name.dump" > "$base.dump.sha256"

{
  echo "# DonaLink backup manifest"
  echo "created_utc $stamp"
  echo "server_major $server_major"
  echo "## migrations"
  psql_q "$URL" "SELECT 'migration ' || name FROM schema_migrations ORDER BY name"
  echo "## row counts: table, count before the dump, count after the dump"
  awk 'NR == FNR { before[$2] = $3; next }
       { b = ($2 in before) ? before[$2] : $3
         print "rows", $2, b, $3
         if (b != $3) printf "Note: table %s changed while the backup ran (%s -> %s rows).\n", $2, b, $3 > "/dev/stderr" }' \
      <(printf '%s\n' "$counts_before") <(printf '%s\n' "$counts_after")
} > "$base.manifest.txt"

finished=1
size="$(du -h "$base.dump" | cut -f1)"
echo "Done: $base.dump ($size)"
echo "      sha256 $hash"
echo "      $base.manifest.txt ($(grep -c '^rows ' "$base.manifest.txt") tables, $(grep -c '^migration ' "$base.manifest.txt") migrations)"
echo "Reminder: photos are stored separately (Vercel Blob) and are not part of this dump."
