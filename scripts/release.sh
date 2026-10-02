#!/usr/bin/env bash
#
# release.sh — Build a release of NoteCove for distribution
#
# Usage:
#   ./scripts/release.sh <version>
#   ./scripts/release.sh --nightly
#
# Example:
#   ./scripts/release.sh 0.4.0
#   ./scripts/release.sh patch    # auto-increment patch version
#   ./scripts/release.sh minor    # auto-increment minor version
#   ./scripts/release.sh --nightly # build without version bump or signing
#
# This script:
#   1. Bumps the version (if semver keyword given) — skipped for --nightly
#   2. Syncs the version across all packages — skipped for --nightly
#   3. Builds the desktop app for macOS
#   4. Packages with electron-builder (notarized for release, signed for --nightly)
#   5. Outputs the release artifacts directory
#
# Prerequisites:
#   - Apple Developer ID certificate installed in keychain (for macOS signing, not needed for --nightly)
#   - pnpm installed
#   - Electron build dependencies installed

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

NIGHTLY=false
VERSION="${1:-}"

if [[ "$VERSION" == "--nightly" ]]; then
  NIGHTLY=true
  VERSION=""
fi

if [[ "$NIGHTLY" == false && -z "$VERSION" ]]; then
  echo "Usage: $0 <version|patch|minor|major>"
  echo "       $0 --nightly"
  echo ""
  echo "Examples:"
  echo "  $0 0.4.0      # Set explicit version"
  echo "  $0 patch       # Bump patch version"
  echo "  $0 minor       # Bump minor version"
  echo "  $0 --nightly   # Build without version bump or signing"
  exit 1
fi

if [[ "$NIGHTLY" == true ]]; then
  echo "=== NoteCove Nightly Build ==="
else
  echo "=== NoteCove Release Build ==="
fi
echo ""

# Check notarization credentials (release only)
if [[ "$NIGHTLY" == false ]]; then
  if [[ -z "${APPLE_ID:-}" || -z "${APPLE_APP_SPECIFIC_PASSWORD:-}" ]]; then
    echo "Error: macOS notarization requires these environment variables:"
    echo "  APPLE_ID                    - Your Apple Developer email"
    echo "  APPLE_APP_SPECIFIC_PASSWORD - App-specific password (xxxx-xxxx-xxxx-xxxx)"
    echo ""
    echo "Generate an app-specific password at:"
    echo "  https://account.apple.com → Sign-In and Security → App-Specific Passwords"
    exit 1
  fi
  echo "Notarization credentials: OK (APPLE_ID=$APPLE_ID)"
  echo ""
fi

# Step 1: Version
if [[ "$NIGHTLY" == true ]]; then
  BASE_VERSION=$(node -p "require('./package.json').version")
  NEW_VERSION="${BASE_VERSION}-nightly.$(date +%Y%m%d)"
  echo "Nightly version: $NEW_VERSION (no version bump)"
else
  if [[ "$VERSION" == "patch" || "$VERSION" == "minor" || "$VERSION" == "major" ]]; then
    echo "Bumping $VERSION version..."
    pnpm version:bump "$VERSION"
  else
    echo "Setting version to $VERSION..."
    pnpm version:bump "$VERSION"
  fi

  pnpm version:sync
  NEW_VERSION=$(node -p "require('./package.json').version")
  echo "Version: $NEW_VERSION"
fi
echo ""

# Step 2: Download embedding model (if not already present)
echo "Checking embedding model..."
if [ ! -f "$REPO_ROOT/packages/desktop/resources/models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx" ]; then
  echo "  Downloading all-MiniLM-L6-v2..."
  node "$REPO_ROOT/packages/desktop/scripts/download-model.mjs"
else
  echo "  Model already present, skipping download."
fi
echo ""

# Step 3: Build shared package (dependency of desktop)
echo "Building shared package..."
pnpm --filter @notecove/shared build
echo ""

# Step 4: Build desktop app
echo "Building desktop app..."
cd packages/desktop

echo "  Building electron-vite..."
# NOTECOVE_RELEASE=true tells gen-build-info.js (run by prebuild) to write
# isNightly:false. The tag isn't created until Mode 3, so git --exact-match
# would otherwise mark every release build as a nightly.
# For --nightly builds we do NOT set this — gen-build-info detects the absence
# of a tag and correctly writes isNightly:true, which disables the auto-updater.
if [[ "$NIGHTLY" == false ]]; then
  NOTECOVE_RELEASE=true pnpm build
else
  pnpm build
fi

echo "  Building CLI bundle..."
pnpm build:cli

echo "  Building Admin CLI bundle..."
pnpm build:admin-cli

echo "  Building MCP package (.mcpb)..."
cd "$REPO_ROOT"
node packages/cli/dist-bundle/cli.cjs mcp --package
cd packages/desktop
echo ""

# Re-sign the share extension with Developer ID (Xcode's dev signature fails notarization)
bash scripts/sign-mac-share-extension.sh
echo ""

# Step 5: Package for macOS
echo "Packaging for macOS..."
if [[ "$NIGHTLY" == true ]]; then
  # NIGHTLY_ARCH (e.g. arm64) limits the build to one arch; unset builds all configured archs.
  # Notarization happens automatically when APPLE_ID/APPLE_APP_SPECIFIC_PASSWORD/APPLE_TEAM_ID are set.
  pnpm exec electron-builder --mac ${NIGHTLY_ARCH:+--$NIGHTLY_ARCH} --publish never \
    --config.extraMetadata.version="$NEW_VERSION"
else
  pnpm exec electron-builder --mac --publish never
fi
echo ""

# Step 6: Linux build skipped — cross-compiled native modules (better-sqlite3 etc.)
# are unlikely to work correctly when built on macOS for Linux.
# Build Linux separately on a Linux host when needed.

# Move MCP package into release artifacts dir
RELEASE_DIR="$REPO_ROOT/desktop-release/$NEW_VERSION"
if [ -f "$REPO_ROOT/notecove-mcp.mcpb" ]; then
  mv "$REPO_ROOT/notecove-mcp.mcpb" "$RELEASE_DIR/notecove-mcp.mcpb"
  echo "MCP package: $RELEASE_DIR/notecove-mcp.mcpb"
  echo ""
fi

# Done
if [[ "$NIGHTLY" == true ]]; then
  echo "=== Nightly build complete ==="
else
  echo "=== Release build complete ==="
fi
echo ""
echo "Artifacts in: $RELEASE_DIR"
echo ""
ls -la "$RELEASE_DIR/" 2>/dev/null || echo "(release directory not found — check build output)"
echo ""

if [[ "$NIGHTLY" == false ]]; then
  echo "Next steps:"
  echo "  1. Test the build locally"
  echo "  2. Upload to update server: ./scripts/upload-release.sh $NEW_VERSION"
  echo "  3. Commit the version bump: git add -A && git commit -m 'release: v$NEW_VERSION'"
else
  echo "Next steps:"
  echo "  1. Test the build locally"
fi
