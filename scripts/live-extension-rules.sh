#!/usr/bin/env bash
# Supabase's live servers decide themselves where some extensions go, whatever a migration asks for (supautils). The local and
# CI image follows an older list, so 0112 passed every test and was refused on live (26 Dec 2026).
#   apply <container>      give a disposable local database the live list (it takes a reload, not a restart)
#   check <database-url>   read only: say whether the live list is still the one the tests use
# Source: supabase/postgres, ansible/files/postgresql_config/supautils.conf.j2
set -euo pipefail
rules='{"pg_cron":{"schema":"pg_catalog"},"amcheck":{"schema":"pg_catalog"},"http":{"schema":"extensions"}}'
setting=supautils.extensions_parameter_overrides
case "${1:-}:${2:+x}" in
  apply:x)
    sql() { docker exec "$1" psql -U supabase_admin -d postgres -X -At -v ON_ERROR_STOP=1 "${@:2}"; }
    sql "$2" -c "alter system set $setting='$rules'" -c 'select pg_reload_conf()' >/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      [[ "$(sql "$2" -c "show $setting")" == "$rules" ]] && { echo 'live extension rules: on'; exit 0; }
      sleep 1
    done
    echo 'The live extension rules did not take effect.' >&2; exit 1 ;;
  check:x)
    live=$(psql "$2" -X -At -v ON_ERROR_STOP=1 -c "select coalesce(current_setting('$setting',true),'')" 2>/dev/null) || live=unreadable
    if [[ "$live" == "$rules" ]]; then echo 'live_extension_rules=same'; else echo "live_extension_rules=different $live"; fi ;;
  *) echo "usage: $0 apply <container> | check <database-url>" >&2; exit 2 ;;
esac
