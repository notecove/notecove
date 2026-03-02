#!/usr/bin/env bash
#
# upload-release.sh — Upload release artifacts to the update server
#
# Usage:
#   ./scripts/upload-release.sh <version> <server-path>
#
# Example:
#   ./scripts/upload-release.sh 0.4.0 user@server:/var/www/notecove.com/updates/
#   ./scripts/upload-release.sh 0.4.0 /local/path/to/updates/
#
# This script uploads:
#   - macOS: .zip file + latest-mac.yml
#   - Linux: .AppImage file + latest-linux.yml
#
# The update server directory structure should be:
#   updates/
#     latest-mac.yml
#     latest-linux.yml
#     NoteCove-0.4.0-arm64-mac.zip
#     NoteCove-0.4.0-x64-mac.zip
#     NoteCove-0.4.0-universal-mac.zip
#     NoteCove-0.4.0.AppImage

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

VERSION="${1:-}"
DEST="${2:-}"

if [[ -z "$VERSION" || -z "$DEST" ]]; then
  echo "Usage: $0 <version> <destination>"
  echo ""
  echo "Examples:"
  echo "  $0 0.4.0 user@server:/var/www/notecove.com/updates/"
  echo "  $0 0.4.0 /local/path/to/updates/"
  echo "  $0 0.4.0 s3://bucket-name/updates/"
  exit 1
fi

RELEASE_DIR="$REPO_ROOT/packages/desktop/release/$VERSION"

if [[ ! -d "$RELEASE_DIR" ]]; then
  echo "Error: Release directory not found: $RELEASE_DIR"
  echo "Run ./scripts/release.sh $VERSION first"
  exit 1
fi

echo "=== Uploading NoteCove v$VERSION ==="
echo "Source: $RELEASE_DIR"
echo "Destination: $DEST"
echo ""

# Collect files to upload
FILES_TO_UPLOAD=()

# macOS ZIP files (for auto-update — electron-updater uses ZIP, not DMG)
for f in "$RELEASE_DIR"/*.zip; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# macOS YAML manifest
if [[ -f "$RELEASE_DIR/latest-mac.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-mac.yml")
fi

# Linux AppImage
for f in "$RELEASE_DIR"/*.AppImage; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# Linux YAML manifest
if [[ -f "$RELEASE_DIR/latest-linux.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-linux.yml")
fi

if [[ ${#FILES_TO_UPLOAD[@]} -eq 0 ]]; then
  echo "Error: No release files found in $RELEASE_DIR"
  exit 1
fi

echo "Files to upload:"
for f in "${FILES_TO_UPLOAD[@]}"; do
  echo "  $(basename "$f") ($(du -h "$f" | cut -f1))"
done
echo ""

# Upload based on destination type
if [[ "$DEST" == s3://* ]]; then
  echo "Uploading to S3..."
  for f in "${FILES_TO_UPLOAD[@]}"; do
    aws s3 cp "$f" "$DEST$(basename "$f")"
  done
elif [[ "$DEST" == *:* ]]; then
  echo "Uploading via rsync (SSH)..."
  rsync -avz --progress "${FILES_TO_UPLOAD[@]}" "$DEST"
else
  echo "Copying to local path..."
  mkdir -p "$DEST"
  cp -v "${FILES_TO_UPLOAD[@]}" "$DEST"
fi

echo ""
echo "=== Upload complete ==="
echo ""
echo "Verify the update server:"
echo "  curl -s ${DEST}latest-mac.yml | head -5"
echo "  curl -s ${DEST}latest-linux.yml | head -5"
