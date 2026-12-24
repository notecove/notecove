#!/usr/bin/env bash
# Runs the iOS accessibility audit (AccessibilityAuditTests) across the variant matrix and
# collects every finding into one file. See ADR/testing/accessibility.md.
#
# Usage: scripts/a11y-audit.sh [findings-file] [test-identifier]
#   findings-file    default: /tmp/nc-ios-a11y-findings.txt (truncated at start)
#   test-identifier  default: AccessibilityAuditTests (any -only-testing target suffix)
# Strict by default (fails on any issue not in knownIssues); set A11Y_STRICT=0 to only record.
set -u
cd "$(dirname "$0")/.."
OUT="${1:-/tmp/nc-ios-a11y-findings.txt}"
TESTS="${2:-AccessibilityAuditTests}"
DEST='platform=iOS Simulator,name=iPhone 17,OS=27.0'
: > "$OUT"
status=0
run_variant() { # appearance textSize [log-suffix]
  echo "== variant: $1 / $2"
  TEST_RUNNER_A11Y_APPEARANCE="$1" TEST_RUNNER_A11Y_TEXT_SIZE="$2" TEST_RUNNER_A11Y_CONTRAST="${CONTRAST:-0}" \
    TEST_RUNNER_A11Y_FINDINGS_FILE="$OUT" TEST_RUNNER_A11Y_STRICT="${A11Y_STRICT:-1}" \
    xcodebuild test -project NoteCove.xcodeproj -scheme NoteCove -destination "$DEST" \
    -only-testing:"NoteCoveUITests/$TESTS" -quiet >"$OUT.$1.$2${3:-}.log" 2>&1 || status=1
}
run_variant light default
run_variant dark default
run_variant light AX5
xcrun simctl ui booted increase_contrast enabled 2>/dev/null
CONTRAST=1 run_variant light default .contrast
xcrun simctl ui booted increase_contrast disabled 2>/dev/null
echo "Findings: $OUT ($(grep -c ' ISSUE ' "$OUT") issues)"
exit $status
