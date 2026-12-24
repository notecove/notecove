#!/usr/bin/env bash
# Build NoteCoveMacShortcuts.app from the macos package and copy it into
# packages/desktop/resources/ so electron-builder can bundle it.
#
# Run from the repository root or packages/desktop directory.
# No-ops silently on non-macOS platforms.

set -euo pipefail

if [[ "$(uname)" != "Darwin" ]]; then
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MACOS_DIR="$(cd "$DESKTOP_DIR/../macos" && pwd)"
RESOURCES_DIR="$DESKTOP_DIR/resources"
DERIVED_DATA="/tmp/NoteCoveMac-build-$$"
DEST="$RESOURCES_DIR/NoteCoveMacShortcuts.app"

echo "[build-mac-shortcuts] Building NoteCoveMacShortcuts.app…"
xcodebuild build \
  -project "$MACOS_DIR/NoteCoveMac.xcodeproj" \
  -scheme NoteCoveMacShortcuts \
  -configuration Release \
  -derivedDataPath "$DERIVED_DATA" \
  -quiet

APP_SRC="$DERIVED_DATA/Build/Products/Release/NoteCoveMacShortcuts.app"

rm -rf "$DEST"
cp -R "$APP_SRC" "$DEST"
rm -rf "$DERIVED_DATA"

echo "[build-mac-shortcuts] Done: $DEST"
