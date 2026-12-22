#!/usr/bin/env bash
# Proves scripts/export-all-tables.sh on a disposable local database (its first argument).
set -euo pipefail
db=$1
[[ "$db" == *@127.0.0.1:* ]] || { echo 'Local database only' >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
sql() { psql "$db" -X -q -v ON_ERROR_STOP=1 -At -c "$1"; }
trap 'sql "drop table if exists public.zz_export_proof"; rm -rf "$work"' EXIT
# A table nobody listed anywhere, with text that breaks a careless export.
sql "drop table if exists public.zz_export_proof"
sql "create table public.zz_export_proof(id int, note text)"
sql "insert into public.zz_export_proof values (1, E'\"quoted\", back\\\\slash,\\ttab\\nnew line'), (2, 'चीनी ₹59'), (3, null)"
"$here/export-all-tables.sh" "$db" "$work/out"
test "$(sql "select jsonb_agg(to_jsonb(x) order by id) from public.zz_export_proof x" | jq -cS .)" = "$(jq -s -cS 'sort_by(.id)' "$work/out/zz_export_proof.ndjson")"
# Every table is there except the pictures, and the counts are the database's.
test "$(sql "select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r'")" = "$(($(find "$work/out" -name '*.ndjson' | wc -l) + 1))"
test "$(jq '.rows.zz_export_proof' "$work/out/manifest.json")" = 3
if "$here/export-all-tables.sh" "$db" "$work/out" 2>/dev/null; then echo 'A non-empty folder was accepted' >&2; exit 1; fi
if "$here/export-all-tables.sh" "${db}_missing" "$work/none" 2>/dev/null; then echo 'An unreachable database passed' >&2; exit 1; fi
echo 'NIGHTLY EXPORT OF EVERY TABLE: PASS'
