#!/usr/bin/env bash
#
# release.sh — Build a release of NoteCove for distribution
#
# Usage:
#   ./scripts/release.sh <version>
#
# Example:
#   ./scripts/release.sh 0.4.0
#   ./scripts/release.sh patch    # auto-increment patch version
#   ./scripts/release.sh minor    # auto-increment minor version
#
# This script:
#   1. Bumps the version (if semver keyword given)
#   2. Syncs the version across all packages
#   3. Builds the desktop app for macOS and Linux
#   4. Outputs the release artifacts directory
#
# Prerequisites:
#   - Apple Developer ID certificate installed in keychain (for macOS signing)
#   - pnpm installed
#   - Electron build dependencies installed

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

VERSION="${1:-}"

if [[ -z "$VERSION" ]]; then
  echo "Usage: $0 <version|patch|minor|major>"
  echo ""
  echo "Examples:"
  echo "  $0 0.4.0    # Set explicit version"
  echo "  $0 patch    # Bump patch version"
  echo "  $0 minor    # Bump minor version"
  exit 1
fi

echo "=== NoteCove Release Build ==="
echo ""

# Check notarization credentials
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

# Step 1: Version bump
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
echo ""

# Step 2: Build shared package (dependency of desktop)
echo "Building shared package..."
pnpm --filter @notecove/shared build
echo ""

# Step 3: Build desktop app
echo "Building desktop app..."
cd packages/desktop

echo "  Building electron-vite..."
pnpm build

echo "  Building browser bundle..."
pnpm build:browser

echo "  Building CLI bundle..."
pnpm build:cli

echo "  Building MCP package (.mcpb)..."
cd "$REPO_ROOT"
node packages/cli/dist-bundle/cli.cjs mcp --package
cd packages/desktop
echo ""

# Step 4: Package for macOS
echo "Packaging for macOS..."
pnpm exec electron-builder --mac --publish never
echo ""

# Step 5: Linux build skipped — cross-compiled native modules (better-sqlite3 etc.)
# are unlikely to work correctly when built on macOS for Linux.
# Build Linux separately on a Linux host when needed.

# Move MCP package into release artifacts dir
RELEASE_DIR="$REPO_ROOT/packages/desktop/release/$NEW_VERSION"
if [ -f "$REPO_ROOT/notecove-mcp.mcpb" ]; then
  mv "$REPO_ROOT/notecove-mcp.mcpb" "$RELEASE_DIR/notecove-mcp.mcpb"
  echo "MCP package: $RELEASE_DIR/notecove-mcp.mcpb"
  echo ""
fi

# Done
echo "=== Release build complete ==="
echo ""
echo "Artifacts in: $RELEASE_DIR"
echo ""
ls -la "$RELEASE_DIR/" 2>/dev/null || echo "(release directory not found — check build output)"
echo ""
echo "Next steps:"
echo "  1. Test the build locally"
echo "  2. Upload to update server: ./scripts/upload-release.sh $NEW_VERSION"
echo "  3. Commit the version bump: git add -A && git commit -m 'release: v$NEW_VERSION'"
