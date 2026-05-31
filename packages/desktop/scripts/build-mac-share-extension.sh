#!/usr/bin/env bash
# Build NoteCoveShareExtension.appex from the macos package and copy it into
# packages/desktop/resources/ so electron-builder can bundle it into Contents/PlugIns.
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
DERIVED_DATA="/tmp/NoteCoveShareExt-build-$$"
DEST="$RESOURCES_DIR/NoteCoveShareExtension.appex"

echo "[build-mac-share-extension] Building NoteCoveShareExtension.appex…"

# Ensure the Xcode project is up to date with project.yml
if command -v xcodegen >/dev/null 2>&1; then
  (cd "$MACOS_DIR" && xcodegen generate)
fi

xcodebuild build \
  -project "$MACOS_DIR/NoteCoveMac.xcodeproj" \
  -scheme NoteCoveShareExtension \
  -configuration Release \
  -derivedDataPath "$DERIVED_DATA" \
  -quiet

APPEX_SRC="$DERIVED_DATA/Build/Products/Release/NoteCoveShareExtension.appex"

if [[ ! -d "$APPEX_SRC" ]]; then
  echo "[build-mac-share-extension] ERROR: built .appex not found at $APPEX_SRC" >&2
  exit 1
fi

mkdir -p "$RESOURCES_DIR"
rm -rf "$DEST"
cp -R "$APPEX_SRC" "$DEST"
rm -rf "$DERIVED_DATA"

echo "[build-mac-share-extension] Done: $DEST"
