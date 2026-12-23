#!/usr/bin/env bash
#
# Proves that a backup can actually be restored, WITHOUT touching production.
#
#   RESTORE_TEST_ADMIN_URL="postgres://postgres@localhost:5432/postgres" scripts/restore-verify.sh backups/donalink-<stamp>.dump
#
# It creates a throw-away database on a LOCAL PostgreSQL server, restores the dump into it, compares every
# table's row count and the list of applied migrations with the manifest written by backup-db.sh, checks the
# things the application depends on, then drops the throw-away database again. It refuses to run against any
# non-local server. Exit codes: 0 passed, 1 check failed, 2 bad usage or unsafe target, 3 tool version problem,
# 4 damaged backup file.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/backup-lib.sh
source "$HERE/backup-lib.sh"

DUMP="${1:-}"
ADMIN_URL="${RESTORE_TEST_ADMIN_URL:-}"
[[ -n "$DUMP" && -f "$DUMP" ]] || { echo "Usage: RESTORE_TEST_ADMIN_URL=postgres://…@localhost/postgres $0 <file.dump>" >&2; exit 2; }
[[ -n "$ADMIN_URL" ]] || { echo "Set RESTORE_TEST_ADMIN_URL to a LOCAL server (it must be allowed to CREATE/DROP DATABASE)." >&2; exit 2; }
for tool in pg_restore psql awk tr sed; do command -v "$tool" >/dev/null 2>&1 || { echo "Missing tool: $tool" >&2; exit 2; }; done
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || { echo "Missing tool: sha256sum (or shasum)" >&2; exit 2; }

# Safety: only local servers. A restore test must never be able to reach production.
case "$ADMIN_URL" in *neon.tech*|*vercel*|*supabase*|*amazonaws*|*azure*|*render.com*|*railway*) echo "Refusing: URL looks like a hosted database." >&2; exit 2;; esac
host="$(psql_q "$ADMIN_URL" "SELECT coalesce(host(inet_server_addr()), 'socket')")"
case "$host" in 127.0.0.1|::1|socket) ;; *) echo "Refusing: $host is not a local address." >&2; exit 2;; esac

# --- 1. Integrity of the file. Only the hash is read from the .sha256 file: the file name, any path in it, a "*"
#        binary marker or Windows line ends in it cannot cause a false failure (or a false pass).
if [[ -f "$DUMP.sha256" ]]; then
  expected="$(strip_cr < "$DUMP.sha256" | awk 'NF { print tolower($1); exit }')"
  actual="$(sha256_of "$DUMP")"
  if [[ -z "$expected" || "$expected" != "$actual" ]]; then
    echo "Checksum mismatch: the backup file is damaged or does not belong to this .sha256 file." >&2
    echo "  expected ${expected:-<none>}" >&2
    echo "  actual   $actual" >&2
    exit 4
  fi
  echo "Checksum OK ($actual)"
else
  echo "Warning: no .sha256 file next to the dump; integrity not checked." >&2
fi

# --- 2. Tool versions: pg_restore must be at least as new as the pg_dump that wrote the file.
listing="$(pg_restore --list "$DUMP" | strip_cr)" || { echo "pg_restore cannot read this file: it is not a valid DonaLink dump." >&2; exit 4; }
dumped_by="$(printf '%s\n' "$listing" | sed -n '/^; *Dumped by pg_dump version:/{s/^[^:]*: *//;p;q;}')"
dumped_from="$(printf '%s\n' "$listing" | sed -n '/^; *Dumped from database version:/{s/^[^:]*: *//;p;q;}')"
local_major=$(( $(psql_q "$ADMIN_URL" 'SHOW server_version_num') / 10000 ))
restore_major="$(major_of "$(pg_restore --version | strip_cr)")"
echo "Dump written by pg_dump ${dumped_by:-unknown} from server ${dumped_from:-unknown}; restoring with pg_restore $restore_major into local server $local_major."
if [[ -n "$dumped_by" ]] && (( restore_major < $(major_of "$dumped_by") )); then
  echo "pg_restore ($restore_major) is older than the pg_dump that wrote this file ($(major_of "$dumped_by")). Install a newer PostgreSQL client." >&2
  exit 3
fi
if [[ -n "$dumped_from" ]] && (( local_major < $(major_of "$dumped_from") )); then
  echo "Warning: the local server ($local_major) is older than the database the dump came from ($(major_of "$dumped_from")); the restore may fail." >&2
fi

# --- 3. Restore into a throw-away database.
base="${DUMP%.dump}"
db="donalink_restore_check_$(date -u +%Y%m%d%H%M%S)_$$"
# Build the throw-away database URL by swapping the database name in the admin URL.
test_url="$(printf '%s' "$ADMIN_URL" | sed -E "s#/[^/?]*(\?|$)#/$db\1#")"
# The cleanup drops only a database that THIS run created: `created` becomes 1 once our own CREATE DATABASE has
# succeeded. If the name was already taken (or the create failed), nothing is dropped.
created=0
cleanup() {
  (( created )) || return 0
  psql "$ADMIN_URL" -X -q -c "DROP DATABASE IF EXISTS \"$db\"" >/dev/null 2>&1 \
    || echo "Warning: could not drop the throw-away database \"$db\". Remove it by hand." >&2
}
trap cleanup EXIT

psql "$ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$db\""
created=1
echo "Restoring into throw-away database $db …"
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$test_url" "$DUMP"

fail=0

# --- 4. Compare with the manifest (accepts the old 3-field rows and the new "before after" rows).
manifest="$base.manifest.txt"
if [[ -f "$manifest" ]]; then
  restored="$(row_counts "$test_url")"
  tables=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="$(printf '%s' "$line" | strip_cr)"
    [[ "$line" == rows\ * ]] || continue
    read -r _ table lo hi <<<"$line"
    if ! [[ "$table" =~ ^[A-Za-z0-9_]+$ && "$lo" =~ ^[0-9]+$ ]]; then echo "Unreadable manifest line: $line"; fail=1; continue; fi
    hi="${hi:-$lo}"
    [[ "$hi" =~ ^[0-9]+$ ]] || hi="$lo"
    min="$lo"; max="$hi"
    if (( lo > hi )); then min="$hi"; max="$lo"; fi
    count="$(printf '%s\n' "$restored" | awk -v t="$table" '$2 == t { print $3; exit }')"
    if [[ -z "$count" ]]; then
      echo "MISMATCH  $table: missing from the restored database"; fail=1
    elif (( count < min || count > max )); then
      if [[ "$min" == "$max" ]]; then want="$min"; else want="$min to $max"; fi
      echo "MISMATCH  $table: backup said $want, restored $count"; fail=1
    fi
    tables=$((tables + 1))
  done < "$manifest"

  want_migrations="$(strip_cr < "$manifest" | sed -E 's/[[:space:]]+$//' | grep '^migration ' | LC_ALL=C sort || true)"
  got_migrations="$(psql_q "$test_url" "SELECT 'migration ' || name FROM schema_migrations" | sed -E 's/[[:space:]]+$//' | LC_ALL=C sort)"
  if [[ "$want_migrations" != "$got_migrations" ]]; then
    echo "MISMATCH  applied migrations differ"
    echo "  manifest: $(printf '%s' "$want_migrations" | tr '\n' ' ')"
    echo "  restored: $(printf '%s' "$got_migrations" | tr '\n' ' ')"
    fail=1
  fi
  echo "Compared $tables tables and $(printf '%s\n' "$got_migrations" | grep -c '^migration ' || true) migrations with the manifest."
else
  echo "Warning: no manifest next to the dump; only checking that the restore ran without errors." >&2
fi

# --- 5. Things the application depends on. A failed check fails the whole run.
check() {
  local label="$1" sql="$2" result
  result="$(psql_q "$test_url" "$sql")"
  if [[ "$result" == "t" ]]; then echo "check ok:     $label"; else echo "check FAILED: $label"; fail=1; fi
}
check "extension pg_trgm is present" "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm')"
check "reservation trigger reserved_quantities_sync is present" "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'reserved_quantities_sync' AND NOT tgisinternal)"
check "table schema_migrations is present" "SELECT to_regclass('public.schema_migrations') IS NOT NULL"
admins="$(psql_q "$test_url" "SELECT count(*) FROM users WHERE role = 'admin'" || echo 0)"
if [[ "$admins" =~ ^[0-9]+$ ]] && (( admins > 0 )); then echo "check ok:     $admins administrator account(s)"; else echo "warning:      no administrator account in this backup"; fi

if (( fail )); then echo "RESTORE CHECK FAILED"; exit 1; fi
echo "RESTORE CHECK PASSED (throw-away database removed)."
