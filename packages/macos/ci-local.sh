#!/bin/bash
set -e

# macOS Companion App Local CI Script
# Runs the NoteCoveMacShortcuts test suite.
#
# -test-timeouts-enabled / -*-test-execution-time-allowance: a hard, harness-level
# per-test wall-clock bound. NWListener binding to a Unix-domain socket has been
# observed to occasionally hang indefinitely (an OS-level NECP flow-registration
# retry loop that never surfaces a public state transition) — these flags
# guarantee xcodebuild itself kills and fails a stuck test rather than hanging CI,
# independent of whatever caused the hang. Do not remove them.

cd "$(dirname "$0")"

/opt/homebrew/bin/xcodegen generate

xcodebuild test \
  -project NoteCoveMac.xcodeproj \
  -scheme NoteCoveMacShortcuts \
  -destination 'platform=macOS' \
  -test-timeouts-enabled YES \
  -default-test-execution-time-allowance 30 \
  -maximum-test-execution-time-allowance 60 \
  "$@"
