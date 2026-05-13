#!/usr/bin/env bash
# Fast iteration build for testing release packaging issues.
# Skips notarization, signing, x64, DMG/zip creation. Builds arm64 .app only.
# Output: desktop-release/<version>/mac-arm64/NoteCove.app
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== Fast Test Build (arm64, no notarize, no sign) ==="
echo ""

echo "Building shared..."
pnpm --filter @notecove/shared build

cd packages/desktop
echo "Building electron-vite..."
NOTECOVE_RELEASE=true pnpm build

echo "Packaging arm64 (.app only, unsigned)..."
pnpm exec electron-builder --mac --arm64 --dir \
  -c.mac.identity=null \
  -c.mac.notarize=false

cd "$REPO_ROOT"
VERSION=$(node -p "require('./package.json').version")
APP="$REPO_ROOT/desktop-release/$VERSION/mac-arm64/NoteCove.app"
echo ""
echo "=== Done ==="
echo "App: $APP"
echo "Run: open '$APP'"
echo "Or:  '$APP/Contents/MacOS/NoteCove'  (to see stdout)"
