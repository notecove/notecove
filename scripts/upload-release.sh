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
#   - macOS: .dmg files, .zip files, latest-mac.yml
#   - Linux: .AppImage/.deb/.rpm files + latest-linux.yml (x64) + latest-linux-arm64.yml (arm64)
#   - Windows: .exe installer, latest-win.yml
#   - downloads.json manifest for the website download page
#
# The update server directory structure should be:
#   updates/
#     downloads.json
#     latest-mac.yml
#     latest-linux.yml
#     latest-win.yml
#     NoteCove-0.4.0.dmg
#     NoteCove-0.4.0-arm64.dmg
#     NoteCove-0.4.0-universal.dmg
#     NoteCove-0.4.0-arm64-mac.zip
#     NoteCove-0.4.0-x64-mac.zip
#     NoteCove-0.4.0-universal-mac.zip
#     NoteCove-0.4.0.AppImage
#     "NoteCove Setup 0.4.0.exe"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="${REPO_ROOT_OVERRIDE:-$(cd "$SCRIPT_DIR/.." && pwd)}"
LAST_UPLOAD_DIR="${LAST_UPLOAD_DIR_OVERRIDE:-$REPO_ROOT/scripts/last-upload}"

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

RELEASE_DIR="$REPO_ROOT/desktop-release/$VERSION"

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

# macOS DMG files (for manual download from website)
for f in "$RELEASE_DIR"/*.dmg; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# macOS ZIP files (for auto-update — electron-updater uses ZIP, not DMG)
for f in "$RELEASE_DIR"/*.zip; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# macOS YAML manifest
if [[ -f "$RELEASE_DIR/latest-mac.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-mac.yml")
fi

# Linux packages
for f in "$RELEASE_DIR"/*.AppImage "$RELEASE_DIR"/*.rpm "$RELEASE_DIR"/*.deb; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# Linux YAML manifests (electron-builder emits one per arch: latest-linux.yml for
# x64, latest-linux-arm64.yml for arm64 — electron-updater picks the one matching
# the installed client's own arch)
if [[ -f "$RELEASE_DIR/latest-linux.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-linux.yml")
fi
if [[ -f "$RELEASE_DIR/latest-linux-arm64.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-linux-arm64.yml")
fi

# Windows EXE installer (electron-builder names it "NoteCove Setup VERSION.exe")
for f in "$RELEASE_DIR"/*.exe; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done
for f in "$RELEASE_DIR"/*.exe.blockmap; do
  [[ -f "$f" ]] && FILES_TO_UPLOAD+=("$f")
done

# Windows YAML manifest
if [[ -f "$RELEASE_DIR/latest-win.yml" ]]; then
  FILES_TO_UPLOAD+=("$RELEASE_DIR/latest-win.yml")
fi

if [[ ${#FILES_TO_UPLOAD[@]} -eq 0 ]]; then
  echo "Error: No release files found in $RELEASE_DIR"
  exit 1
fi

# --- Generate downloads.json manifest for the website ---
echo "Generating downloads.json..."

# Parse version and releaseDate from latest-mac.yml (or use defaults)
RELEASE_DATE=""
if [[ -f "$RELEASE_DIR/latest-mac.yml" ]]; then
  RELEASE_DATE=$(grep '^releaseDate:' "$RELEASE_DIR/latest-mac.yml" | sed "s/^releaseDate: *'\\(.*\\)'/\\1/")
fi
if [[ -z "$RELEASE_DATE" ]]; then
  RELEASE_DATE=$(date -u +"%Y-%m-%dT%H:%M:%S.000Z")
fi

# Helper: get file size in bytes (portable across macOS and Linux)
file_size() {
  if [[ "$(uname)" == "Darwin" ]]; then
    stat -f%z "$1"
  else
    stat -c%s "$1"
  fi
}

# Helper: compute sha256 of a local file
sha256_file() {
  if [[ "$(uname)" == "Darwin" ]]; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

# Build download entries from actual files in the release directory
DOWNLOADS_JSON="{"
DOWNLOADS_JSON+="\"version\":\"$VERSION\","
DOWNLOADS_JSON+="\"releaseDate\":\"$RELEASE_DATE\","
DOWNLOADS_JSON+="\"baseUrl\":\"/updates/\","
DOWNLOADS_JSON+="\"downloads\":{"

FIRST_ENTRY=true

# macOS arm64 DMG
DMG_ARM64="$RELEASE_DIR/NoteCove-${VERSION}-arm64.dmg"
if [[ -f "$DMG_ARM64" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"mac-arm64\":{\"url\":\"$(basename "$DMG_ARM64")\",\"size\":$(file_size "$DMG_ARM64")}"
  FIRST_ENTRY=false
fi

# macOS x64 DMG (naming convention: NoteCove-VERSION.dmg for x64)
DMG_X64="$RELEASE_DIR/NoteCove-${VERSION}.dmg"
if [[ -f "$DMG_X64" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"mac-x64\":{\"url\":\"$(basename "$DMG_X64")\",\"size\":$(file_size "$DMG_X64")}"
  FIRST_ENTRY=false
fi

# Compute sha256 for Homebrew cask (from local files before upload)
MAC_ARM64_SHA256=""
MAC_X64_SHA256=""
if [[ -f "$DMG_ARM64" ]]; then
  echo "Computing sha256 for arm64 DMG (for Homebrew cask)..."
  MAC_ARM64_SHA256="$(sha256_file "$DMG_ARM64")"
  echo "  arm64 sha256: $MAC_ARM64_SHA256"
fi
if [[ -f "$DMG_X64" ]]; then
  echo "Computing sha256 for x64 DMG (for Homebrew cask)..."
  MAC_X64_SHA256="$(sha256_file "$DMG_X64")"
  echo "  x64   sha256: $MAC_X64_SHA256"
fi
echo ""

# macOS universal DMG
DMG_UNIVERSAL="$RELEASE_DIR/NoteCove-${VERSION}-universal.dmg"
if [[ -f "$DMG_UNIVERSAL" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"mac-universal\":{\"url\":\"$(basename "$DMG_UNIVERSAL")\",\"size\":$(file_size "$DMG_UNIVERSAL")}"
  FIRST_ENTRY=false
fi

# Linux x64 AppImage (electron-builder uses -x86_64 suffix on Linux)
APPIMAGE="$RELEASE_DIR/NoteCove-${VERSION}-x86_64.AppImage"
if [[ ! -f "$APPIMAGE" ]]; then
  APPIMAGE="$RELEASE_DIR/NoteCove-${VERSION}.AppImage"
fi
if [[ -f "$APPIMAGE" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"linux-x64\":{\"url\":\"$(basename "$APPIMAGE")\",\"size\":$(file_size "$APPIMAGE")}"
  FIRST_ENTRY=false
fi

# Linux arm64 AppImage
APPIMAGE_ARM64="$RELEASE_DIR/NoteCove-${VERSION}-arm64.AppImage"
if [[ -f "$APPIMAGE_ARM64" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"linux-arm64\":{\"url\":\"$(basename "$APPIMAGE_ARM64")\",\"size\":$(file_size "$APPIMAGE_ARM64")}"
  FIRST_ENTRY=false
fi

# Windows x64 EXE (electron-builder names it "NoteCove Setup VERSION.exe")
WIN_EXE="$RELEASE_DIR/NoteCove Setup ${VERSION}.exe"
if [[ -f "$WIN_EXE" ]]; then
  $FIRST_ENTRY || DOWNLOADS_JSON+=","
  DOWNLOADS_JSON+="\"win-x64\":{\"url\":\"$(basename "$WIN_EXE")\",\"size\":$(file_size "$WIN_EXE")}"
  FIRST_ENTRY=false
fi

DOWNLOADS_JSON+="}}"

# Pretty-print with python if available, otherwise write compact JSON
DOWNLOADS_FILE="$RELEASE_DIR/downloads.json"
if command -v python3 &>/dev/null; then
  echo "$DOWNLOADS_JSON" | python3 -m json.tool > "$DOWNLOADS_FILE"
elif command -v python &>/dev/null; then
  echo "$DOWNLOADS_JSON" | python -m json.tool > "$DOWNLOADS_FILE"
else
  echo "$DOWNLOADS_JSON" > "$DOWNLOADS_FILE"
fi

FILES_TO_UPLOAD+=("$DOWNLOADS_FILE")
echo "  Generated: downloads.json"
echo ""

echo "Files to upload:"
for f in "${FILES_TO_UPLOAD[@]}"; do
  echo "  $(basename "$f") ($(du -h "$f" | cut -f1))"
done
echo ""

# --- Backup existing manifests from server before overwriting ---
MANIFEST_FILES=(downloads.json latest-mac.yml latest-linux.yml latest-linux-arm64.yml latest-win.yml)
BACKUP_TIMESTAMP="$(date -u +"%Y%m%d-%H%M%S")"
BACKUP_DIR="$RELEASE_DIR/pre-upload-backup/$BACKUP_TIMESTAMP"

echo "Backing up existing server manifests (if any)..."
BACKED_UP=false

mkdir -p "$BACKUP_DIR"
if [[ "$DEST" == s3://* ]]; then
  for mf in "${MANIFEST_FILES[@]}"; do
    if aws s3 cp "${DEST}${mf}" "$BACKUP_DIR/$mf" 2>/dev/null; then
      BACKED_UP=true
    fi
  done
elif [[ "$DEST" == *:* ]]; then
  # SSH/rsync: extract user@host:/path components
  REMOTE_HOST="${DEST%%:*}"
  REMOTE_PATH="${DEST#*:}"
  for mf in "${MANIFEST_FILES[@]}"; do
    if rsync -q "${REMOTE_HOST}:${REMOTE_PATH}${mf}" "$BACKUP_DIR/$mf" 2>/dev/null; then
      BACKED_UP=true
    fi
  done
else
  for mf in "${MANIFEST_FILES[@]}"; do
    if [[ -f "${DEST}${mf}" ]]; then
      cp "${DEST}${mf}" "$BACKUP_DIR/$mf"
      BACKED_UP=true
    fi
  done
fi

if $BACKED_UP; then
  echo "  Backed up to: $BACKUP_DIR"
else
  echo "  No existing manifests found on server (first upload or server is empty — skipping backup)"
  rmdir "$BACKUP_DIR" 2>/dev/null || true
  rmdir "$(dirname "$BACKUP_DIR")" 2>/dev/null || true
fi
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

# --- Update scripts/last-upload/ with newly uploaded manifests ---
echo ""
echo "Updating scripts/last-upload/..."
mkdir -p "$LAST_UPLOAD_DIR"
for mf in "${MANIFEST_FILES[@]}"; do
  if [[ -f "$RELEASE_DIR/$mf" ]]; then
    cp "$RELEASE_DIR/$mf" "$LAST_UPLOAD_DIR/$mf"
  fi
done
echo "  Updated: $LAST_UPLOAD_DIR"
echo ""
echo "  REMINDER: commit scripts/last-upload/ to record this release:"
echo "    git add scripts/last-upload/ && git commit -m 'chore: update last-upload manifests for v$VERSION'"

# --- Update Homebrew cask in tap repo ---
if [[ -n "${SKIP_HOMEBREW_CASK_UPDATE:-}" ]]; then
  echo ""
  echo "Skipping Homebrew cask update (SKIP_HOMEBREW_CASK_UPDATE set)."
elif [[ -n "$MAC_ARM64_SHA256" && -n "$MAC_X64_SHA256" ]]; then
  echo ""
  echo "Updating Homebrew cask..."
  "$SCRIPT_DIR/update-homebrew-cask.sh" "$VERSION" "$MAC_ARM64_SHA256" "$MAC_X64_SHA256"
else
  echo ""
  echo "Skipping Homebrew cask update (no macOS DMG artifacts found)."
fi

echo ""
echo "=== Upload complete ==="
echo ""
echo "Verify the update server:"
echo "  curl -s ${DEST}latest-mac.yml | head -5"
echo "  curl -s ${DEST}latest-linux.yml | head -5"
echo "  curl -s ${DEST}latest-linux-arm64.yml | head -5"
echo "  curl -s ${DEST}latest-win.yml | head -5"
echo "  curl -s ${DEST}downloads.json | python3 -m json.tool"
echo ""
echo "To roll back to a previous release:"
echo "  ./scripts/rollback-release.sh <version> $DEST"
