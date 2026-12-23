#!/usr/bin/env bash
# Shared helpers for backup-db.sh and restore-verify.sh (sourced, never run on its own).
#
# Everything here is written to survive the differences between Linux, macOS and Windows (Git Bash / WSL):
# Windows-style line ends (CRLF) in tool output, sha256sum versus shasum, and checksum files that carry a
# path or a "*" binary marker.

# Remove carriage returns (Windows line ends) from a stream.
strip_cr() { tr -d '\r'; }

# psql_q <url> <sql>: run one statement, print values one per line, no headers, no carriage returns.
psql_q() { psql "$1" -X -q -v ON_ERROR_STOP=1 -At -c "$2" | strip_cr; }

# sha256_of <file>: print only the lower-case hash (never the file name, a path or a "*" marker).
sha256_of() {
  local out
  if command -v sha256sum >/dev/null 2>&1; then out="$(sha256sum "$1")"
  elif command -v shasum >/dev/null 2>&1; then out="$(shasum -a 256 "$1")"
  else echo "Need sha256sum or shasum." >&2; return 1; fi
  printf '%s\n' "$out" | strip_cr | awk '{ print tolower($1); exit }'
}

# row_counts <url>: "rows <table> <count>" for every ordinary table in schema public, from ONE connection.
row_counts() {
  local union
  union="$(psql_q "$1" "SELECT coalesce(string_agg(format('SELECT %L::text AS t, count(*) AS n FROM public.%I', tablename, tablename), ' UNION ALL ' ORDER BY tablename), 'SELECT NULL::text AS t, 0::bigint AS n WHERE false') FROM pg_tables WHERE schemaname = 'public'")"
  psql_q "$1" "SELECT 'rows ' || t || ' ' || n FROM ($union) c ORDER BY t"
}

# major_of <text containing a version>: "PostgreSQL 16.4" -> 16, "18.0 (Ubuntu ...)" -> 18.
major_of() { printf '%s\n' "$1" | sed -E 's/^[^0-9]*([0-9]+).*/\1/'; }
