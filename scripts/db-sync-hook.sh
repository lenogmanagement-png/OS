#!/usr/bin/env bash
#
# Stop-hook wrapper around `pnpm --filter @workspace/scripts run db:sync`.
#
# The wrapper exists for two reasons the raw script cannot cover on its own:
#
#  1. It ALWAYS exits 0. A Stop hook that exits non-zero blocks the turn from
#     ending and feeds its output back to the model — which, for a schema that
#     needs a human decision, would loop: the model cannot resolve it, tries to
#     stop again, and is blocked again. The finding is surfaced to the user as
#     a systemMessage instead, which is where the decision belongs.
#  2. It stays silent when there is nothing to say. db:sync prints nothing when
#     the schema and the database already agree, and a hook that announces
#     itself every turn is a hook people turn off.
#
# See scripts/src/db-sync.ts for what counts as safe to apply automatically.
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 0

output=$(pnpm --filter @workspace/scripts run db:sync 2>&1)
status=$?

# Drop pnpm's own preamble ("> @workspace/scripts@0.0.0 db:sync", the echoed
# command line, blank lines) so the message is the script's own words.
body=$(printf '%s\n' "$output" \
  | grep -vE '^(>|$|/.*:$)' \
  | grep -vE 'ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL|^Exit status ')

# Nothing to report: schema and database agree.
if [ -z "${body//[[:space:]]/}" ]; then
  exit 0
fi

if [ "$status" -eq 0 ]; then
  heading="Database schema updated automatically:"
else
  heading="Database schema NOT applied — needs your decision:"
fi

if command -v jq >/dev/null 2>&1; then
  printf '%s\n\n%s\n' "$heading" "$body" \
    | jq -Rs '{systemMessage: ., suppressOutput: true}'
else
  # No jq: fall back to plain text, which still reaches the transcript.
  printf '%s\n\n%s\n' "$heading" "$body"
fi

exit 0
