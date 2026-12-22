#!/usr/bin/env bash
# Installs Playwright's Chromium for the browser tests. The download normally takes seconds, but it has hung for
# many minutes and held up a production deploy (22 Dec): a stuck try is stopped and started again.
set -euo pipefail
# GitHub's Ubuntu image carries a Google Chrome apt source that Playwright does not need. During repository
# metadata rotations it can return a transient Hash Sum mismatch and stop the tests from even starting.
bash "$(dirname "$0")/remove-chrome-apt-source.sh"
pnpm --filter @dsb-pro/admin exec playwright install-deps chromium
for try in 1 2 3; do
  if timeout --kill-after=10 180 pnpm --filter @dsb-pro/admin exec playwright install chromium; then exit 0; fi
  echo "Chromium download try $try did not finish" >&2
done
exit 1
