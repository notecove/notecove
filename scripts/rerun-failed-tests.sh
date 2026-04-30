#!/bin/bash
# Parse a Playwright test output log and emit a command to rerun failed tests.
#
# Playwright's failure summary numbers each failure as:
#   N) [project] › e2e/file.spec.ts:LINE:COL › describe › test name
# This includes both hard failures (failed all retries) and tests that were
# flaky during the run (failed at least once before passing on retry). Both are
# worth rerunning — flakes verify stability, hard fails verify fixes.
#
# Lines are typically wrapped with a leading `[timestamp]: ` prefix from a
# logger and a turborepo prefix `@scope/pkg:script:`. Both are stripped before
# matching so this works on raw Playwright output as well.
#
# Usage: ./scripts/rerun-failed-tests.sh testout.log

set -e

if [ -z "$1" ]; then
    echo "Usage: $0 <test-output-log>" >&2
    exit 1
fi

if [ ! -f "$1" ]; then
    echo "Error: File '$1' not found" >&2
    exit 1
fi

failed_tests=$(
    # Strip ANSI escape sequences
    sed 's/\x1b\[[0-9;]*m//g' "$1" |
    # Strip leading [timestamp]: prefix, if present
    sed -E 's/^\[[0-9T:.+-]+\]: //' |
    # Strip turborepo `@scope/pkg:script:` prefix, if present
    sed -E 's/^@[^:]+:[^:]+:[^:]+:[[:space:]]*//' |
    # Match the numbered failure-summary lines:
    #   `   N) [project] › e2e/foo.spec.ts:L:C › ...`
    grep -E '^[[:space:]]*[0-9]+\) \[[^]]+\] › e2e/[^[:space:]]+\.spec\.ts:[0-9]+:[0-9]+ ›' |
    # Extract just the e2e/path:line:col portion
    sed -E 's|^[[:space:]]*[0-9]+\) \[[^]]+\] › (e2e/[^[:space:]]+\.spec\.ts:[0-9]+:[0-9]+) ›.*|\1|' |
    sort -u
)

if [ -z "$failed_tests" ]; then
    echo "No failed tests found in $1" >&2
    exit 0
fi

count=$(printf '%s\n' "$failed_tests" | wc -l | tr -d ' ')
tests_args=$(printf '%s ' $failed_tests)

echo "# Re-run $count failed test(s):"
echo "pnpm --filter @notecove/desktop test:e2e --workers=1 $tests_args"
