#!/usr/bin/env bash
#
# rollback-release.sh — Restore release manifests from a previous release to the update server
#
# Usage:
#   ./scripts/rollback-release.sh <version> <server-path>
#
# Example:
#   ./scripts/rollback-release.sh 0.3.5 user@server:/var/www/notecove.com/updates/
#   ./scripts/rollback-release.sh 0.3.5 /local/path/to/updates/
#   ./scripts/rollback-release.sh 0.3.5 s3://bucket-name/updates/
#
# This script restores the three release manifests from a previous local release directory:
#   - downloads.json        (website download page manifest)
#   - latest-mac.yml        (macOS auto-updater manifest)
#   - latest-linux.yml      (Linux auto-updater manifest)
#
# It does NOT restore binary files (DMG, AppImage, ZIP) — those are never deleted
# from the server when a new release is uploaded.
#
# Prerequisites:
#   The local desktop-release/<version>/ directory must exist and contain the manifest
#   files. This is created by ./scripts/release.sh and populated by upload-release.sh.
#
# To find available local releases:
#   ls desktop-release/

set -euo pipefail

REPO_ROOT="${REPO_ROOT_OVERRIDE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"

VERSION="${1:-}"
DEST="${2:-}"

if [[ -z "$VERSION" || -z "$DEST" ]]; then
  echo "Usage: $0 <version> <destination>"
  echo ""
  echo "Examples:"
  echo "  $0 0.3.5 user@server:/var/www/notecove.com/updates/"
  echo "  $0 0.3.5 /local/path/to/updates/"
  echo "  $0 0.3.5 s3://bucket-name/updates/"
  echo ""
  echo "Available local releases:"
  if [[ -d "$REPO_ROOT/desktop-release" ]]; then
    ls "$REPO_ROOT/desktop-release/" 2>/dev/null | sort -V || echo "  (none)"
  else
    echo "  (no desktop-release/ directory found)"
  fi
  exit 1
fi

RELEASE_DIR="$REPO_ROOT/desktop-release/$VERSION"

if [[ ! -d "$RELEASE_DIR" ]]; then
  echo "Error: Release directory not found: $RELEASE_DIR"
  echo ""
  echo "Available local releases:"
  if [[ -d "$REPO_ROOT/desktop-release" ]]; then
    ls "$REPO_ROOT/desktop-release/" 2>/dev/null | sort -V || echo "  (none)"
  else
    echo "  (no desktop-release/ directory found)"
  fi
  exit 1
fi

MANIFEST_FILES=(downloads.json latest-mac.yml latest-linux.yml)
MISSING=()
for mf in "${MANIFEST_FILES[@]}"; do
  [[ -f "$RELEASE_DIR/$mf" ]] || MISSING+=("$mf")
done

if [[ ${#MISSING[@]} -gt 0 ]]; then
  echo "Error: The following manifest files are missing from $RELEASE_DIR:"
  for mf in "${MISSING[@]}"; do
    echo "  - $mf"
  done
  echo ""
  echo "These files are created by upload-release.sh when a release is uploaded."
  echo "If this was a very old release, you may need to reconstruct them manually."
  exit 1
fi

echo "=== Rolling back to NoteCove v$VERSION ==="
echo "Source: $RELEASE_DIR"
echo "Destination: $DEST"
echo ""
echo "Manifests to restore:"
for mf in "${MANIFEST_FILES[@]}"; do
  echo "  $mf"
done
echo ""

FILES_TO_UPLOAD=("$RELEASE_DIR/downloads.json" "$RELEASE_DIR/latest-mac.yml" "$RELEASE_DIR/latest-linux.yml")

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
echo "=== Rollback complete ==="
echo ""
echo "Verify the update server now points to v$VERSION:"
echo "  curl -s ${DEST}latest-mac.yml | head -5"
echo "  curl -s ${DEST}latest-linux.yml | head -5"
echo "  curl -s ${DEST}downloads.json | python3 -m json.tool"
