#!/usr/bin/env bash
# Supabase's live servers decide themselves where some extensions go, whatever a migration asks for (supautils). The local and
# CI image follows an older list, so 0112 passed every test and was refused on live (26 Dec 2026).
#   apply <container>      give a disposable local database the published list (it takes a reload, not a restart)
#   check <database-url>   read only: which list live follows, where it puts http, and where http is now
#   api <url> <anon-key>   read only: the API must not serve "extensions" (its http add-on can call any address)
# Published list: supabase/postgres, ansible/files/postgresql_config/supautils.conf.j2
# check and api report and never fail: whoever starts the upgrade reads them first.
set -euo pipefail
rules='{"pg_cron":{"schema":"pg_catalog"},"amcheck":{"schema":"pg_catalog"},"http":{"schema":"extensions"}}'
setting=supautils.extensions_parameter_overrides
usage() { echo "usage: $0 apply <container> | check <database-url> | api <url> <anon-key>" >&2; exit 2; }
case "${1:-}:$#" in
  apply:2)
    sql() { docker exec "$1" psql -U supabase_admin -d postgres -X -At -v ON_ERROR_STOP=1 "${@:2}"; }
    sql "$2" -c "alter system set $setting='$rules'" -c 'select pg_reload_conf()' >/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      [[ "$(sql "$2" -c "show $setting")" == "$rules" ]] && { echo 'live extension rules: on'; exit 0; }
      sleep 1
    done
    echo 'The live extension rules did not take effect.' >&2; exit 1 ;;
  check:2)
    psql "$2" -X -At -v ON_ERROR_STOP=1 2>/dev/null <<SQL || echo 'live_http_rule=unreadable'
with live as (select nullif(current_setting('$setting',true),'')::jsonb as rules)
select 'live_http_rule='||coalesce(rules->'http'->>'schema','none')||E'\nlive_extension_rules='
 ||case when rules='$rules'::jsonb then 'same' else 'different '||coalesce(rules::text,'none') end
 ||E'\nlive_http_installed='||coalesce((select n.nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='http'),'no')
from live;
SQL
    ;;
  api:3)
    [[ -n "$2" && -n "$3" ]] || { echo 'live_api_closed=unreadable (no address or key was given)'; exit 0; }
    answer=$(curl -sS --max-time 20 -w '\n%{http_code}' "${2%/}/rest/v1/none" -H "apikey: $3" -H 'Accept-Profile: extensions' 2>/dev/null) || true
    status=${answer##*$'\n'} body=${answer%$'\n'*}
    code=$(jq -r '.code? // empty' <<<"$body" 2>/dev/null) || code=
    said=$(jq -r '[.message?,.hint?]|map(select(.!=null))|join(" ")|gsub("\\s+";" ")|.[0:200]' <<<"$body" 2>/dev/null) || said=
    case "$code" in
      PGRST106) echo "live_api_closed=yes ($said)" ;;
      PGRST205 | 42P01) echo "live_api_closed=NO: the API serves the extensions schema ($said)" ;;
      *) echo "live_api_closed=unreadable (status ${status:-none} ${code:-no code} $said)" ;;
    esac ;;
  *) usage ;;
esac
