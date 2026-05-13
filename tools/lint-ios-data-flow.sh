#!/usr/bin/env bash
# Lint iOS Views for data flow ADR violations
# See ADR/architecture/data-flow.md
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TOOL_DIR="$SCRIPT_DIR/swift-data-flow-lint"
VIEWS_DIR="$SCRIPT_DIR/../packages/ios/NoteCove/Views"

# Build the lint tool (release for speed)
echo "Building swift-data-flow-lint..."
cd "$TOOL_DIR"
swift build -c release --quiet 2>/dev/null || swift build -c release

# Run the lint
echo "Linting iOS Views for data flow violations..."
exec .build/release/swift-data-flow-lint \
    --allowlist DebugUtilitiesView.swift,NoteInfoView.swift \
    "$VIEWS_DIR"
