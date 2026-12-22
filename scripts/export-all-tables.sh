#!/usr/bin/env bash
# The readable second copy of the whole database: one file per table, one JSON object per line, all read at the
# same moment, with the row counts in manifest.json. It takes every table there is, so a new one is never
# forgotten (until 22 Dec 2026 a fixed list left out returns, opening balances and orders).
# Left out on purpose: purchase_draft_photos (pictures; the main backup holds them).
#
#   scripts/export-all-tables.sh "$DB_URL" <empty dir>
set -euo pipefail
db=$1 dir=$2
mkdir -p "$dir"
[[ -z "$(ls -A "$dir")" ]] || { echo "$dir is not empty" >&2; exit 1; }
tables=$(psql "$db" -X -v ON_ERROR_STOP=1 -At -c "select relname from pg_class
  where relnamespace='public'::regnamespace and relkind='r' and relname<>'purchase_draft_photos' order by relname")
[[ -n "$tables" ]] || { echo 'No tables found' >&2; exit 1; }
{
  echo 'begin isolation level repeatable read read only;'
  while read -r t; do
    # CSV with control characters as quote and separator writes the JSON exactly as it is.
    printf "\\\\copy (select to_jsonb(x) from public.\"%s\" x) to '%s/%s.ndjson' with (format csv, quote e'\\\\x01', delimiter e'\\\\x02')\n" "$t" "$dir" "$t"
    printf "\\\\copy (select count(*) from public.\"%s\") to '%s/%s.count'\n" "$t" "$dir" "$t"
  done <<<"$tables"
  echo 'commit;'
} | psql "$db" -X -q -v ON_ERROR_STOP=1 >/dev/null
counts='{}'
while read -r t; do
  want=$(cat "$dir/$t.count"); rm "$dir/$t.count"
  # Every line must read as one JSON object, and there must be as many as the table has rows.
  got=$(jq -cn 'reduce inputs as $r (0; if ($r|type)=="object" then .+1 else error("not an object") end)' "$dir/$t.ndjson")
  [[ "$got" == "$want" ]] || { echo "$t: $got of $want rows written" >&2; exit 1; }
  counts=$(jq -c --arg t "$t" --argjson n "$want" '.[$t]=$n' <<<"$counts")
done <<<"$tables"
jq -n --argjson rows "$counts" '{schemaVersion:4,exportKind:"portable-business-data-all-tables",exportedAt:(now|todate),rows:$rows}' >"$dir/manifest.json"
echo "tables exported: $(wc -l <<<"$tables")"
