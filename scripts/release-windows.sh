#!/usr/bin/env bash
#
# release-windows.sh — Build a Windows release of NoteCove for distribution
#
# Run this on a Windows host AFTER the macOS release has already bumped and
# committed the version. The version is read from package.json — do not
# pass a bump keyword here.
#
# Usage:
#   ./scripts/release-windows.sh
#   ./scripts/release-windows.sh --nightly
#
# This script:
#   1. Reads the current version from package.json (no bump)
#   2. Downloads the embedding model if not already present
#   3. Builds the shared package
#   4. Builds the desktop app for Windows (AppImage + deb)
#   5. Outputs the release artifacts directory
#
# Prerequisites:
#   - pnpm installed
#   - Electron build dependencies installed (libgtk, libnss, etc.)
#   - Run `pnpm install` first if node_modules are missing

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

NIGHTLY=false
if [[ "${1:-}" == "--nightly" ]]; then
  NIGHTLY=true
fi

if [[ "$NIGHTLY" == true ]]; then
  echo "=== NoteCove Windows Nightly Build ==="
  BASE_VERSION=$(node -p "require('./package.json').version")
  NEW_VERSION="${BASE_VERSION}-nightly.$(date +%Y%m%d)"
  echo "Nightly version: $NEW_VERSION"
else
  echo "=== NoteCove Windows Release Build ==="
  NEW_VERSION=$(node -p "require('./package.json').version")
  echo "Version: $NEW_VERSION"
fi
echo ""

# Step 1: Download embedding model (if not already present)
echo "Checking embedding model..."
if [ ! -f "$REPO_ROOT/packages/desktop/resources/models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx" ]; then
  echo "  Downloading all-MiniLM-L6-v2..."
  node "$REPO_ROOT/packages/desktop/scripts/download-model.mjs"
else
  echo "  Model already present, skipping download."
fi
echo ""

# Step 2: Build shared package (dependency of desktop)
echo "Building shared package..."
pnpm --filter @notecove/shared build
echo ""

# Step 3: Build desktop app
echo "Building desktop app..."
cd packages/desktop

echo "  Building electron-vite..."
NOTECOVE_RELEASE=true pnpm build

echo "  Building CLI bundle..."
pnpm build:cli

echo "  Building Admin CLI bundle..."
pnpm build:admin-cli

echo "  Building MCP package (.mcpb)..."
cd "$REPO_ROOT"
node packages/cli/dist-bundle/cli.cjs mcp --package
cd packages/desktop
echo ""

# Hide mpc-native binding.gyp — @electron/rebuild detects native modules by
# scanning for binding.gyp files; mpc-native uses macOS-only frameworks and
# must not be rebuilt on Windows.
MPC_GYP="$REPO_ROOT/packages/mpc-native/binding.gyp"
mv "$MPC_GYP" "${MPC_GYP}.bak"
trap 'mv "${MPC_GYP}.bak" "$MPC_GYP" 2>/dev/null || true' EXIT

# Step 4: Package for Windows
echo "Packaging for Windows..."
if [[ "$NIGHTLY" == true ]]; then
  pnpm exec electron-builder --windows --publish never \
    --config.extraMetadata.version="$NEW_VERSION"
else
  pnpm exec electron-builder --windows --publish never
fi
echo ""

# Move MCP package into release artifacts dir (only if not already moved by macOS build)
RELEASE_DIR="$REPO_ROOT/desktop-release/$NEW_VERSION"
mkdir -p "$RELEASE_DIR"
if [ -f "$REPO_ROOT/notecove-mcp.mcpb" ]; then
  mv "$REPO_ROOT/notecove-mcp.mcpb" "$RELEASE_DIR/notecove-mcp.mcpb"
  echo "MCP package: $RELEASE_DIR/notecove-mcp.mcpb"
  echo ""
fi

# Done
if [[ "$NIGHTLY" == true ]]; then
  echo "=== Windows nightly build complete ==="
else
  echo "=== Windows release build complete ==="
fi
echo ""
echo "Artifacts in: $RELEASE_DIR"
echo ""
ls -la "$RELEASE_DIR/" 2>/dev/null || echo "(release directory not found — check build output)"
echo ""

if [[ "$NIGHTLY" == false ]]; then
  echo "Next steps:"
  echo "  1. Test the build locally"
  echo "  2. Copy Windows artifacts to the macOS release dir (if building remotely):"
  echo "       scp <windows-host>:$RELEASE_DIR/*.AppImage <windows-host>:$RELEASE_DIR/*.deb \\"
  echo "           <windows-host>:$RELEASE_DIR/latest-windows.yml ./desktop-release/$NEW_VERSION/"
  echo "  3. Upload combined artifacts: ./scripts/upload-release.sh $NEW_VERSION"
fi
