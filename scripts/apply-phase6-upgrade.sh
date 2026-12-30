#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 <database-url> <foundation|hardening|phase65|batcha|batchb|p1|p2|c0|c1|c2|c3|c3b|r0|d1|r0b|o1|o2|d2b|d3a|billdocs|partyarchive|profit|supplierschedule|partymerge|itemindex|billextras|salepricing|billedit|remarks|remarksfix|billcode|backlog|offlineitems|offlinebillchange|itemnamelock|offlinesupplierpay|supplierbillsearch|shopcontact|storefront|publiccatalog|orders|orderfulfil|storefrontupi|storefrontux|orderadjust|itemrestore|shopreset|saleheldstock|pricecheck|costignore|staffnoprice|dpdperase|expiry|gstr1|repack|quickbill|quickedit|itemalias|aientries|aiphoto|ailearn|ailearnedit|repackfifo|stockclose|dbguard|billscan|billnames|itemedit|stockvalue|cartonsize|cartonprice|billinggroup|pricebatch|billreader|ownreader|aierrmask|crashlog|lowstock|all> [...]" >&2
  exit 2
}

[[ $# -ge 2 ]] || usage
database_url=$1
shift

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd "$script_dir/.." && pwd)

for group in "$@"; do
  case "$group" in
    foundation|hardening|phase65|batcha|batchb|p1|p2|c0|c1|c2|c3|c3b|r0|d1|r0b|o1|o2|d2b|d3a|billdocs|partyarchive|profit|supplierschedule|partymerge|itemindex|billextras|salepricing|billedit|remarks|remarksfix|billcode|backlog|offlineitems|offlinebillchange|itemnamelock|offlinesupplierpay|supplierbillsearch|shopcontact|storefront|publiccatalog|orders|orderfulfil|storefrontupi|storefrontux|orderadjust|itemrestore|shopreset|saleheldstock|pricecheck|costignore|staffnoprice|dpdperase|expiry|gstr1|repack|quickbill|quickedit|itemalias|aientries|aiphoto|ailearn|ailearnedit|repackfifo|stockclose|dbguard|billscan|billnames|itemedit|stockvalue|cartonsize|cartonprice|billinggroup|pricebatch|billreader|ownreader|aierrmask|crashlog|lowstock|all) ;;
    *) echo "Unknown Phase 6 migration group: $group" >&2; usage ;;
  esac
done

# This shell script is kept as a backward-compatible wrapper with an
# unchanged invocation syntax (mechanism point 3). Manifest validation,
# checksum computation and receipt insertion now live in the Node pg
# transaction runner, which avoids the shell/SQL quoting hazards of
# generating parameterized INSERT statements as text. One `node` process
# opens exactly one transaction per invocation covering every selected
# group; it applies each file's SQL then inserts its receipt, and rolls
# back both schema and receipt changes together on any failure.
exec node "$repo_root/scripts/apply-migrations-with-receipts.mjs" "$database_url" "$@"
