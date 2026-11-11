#!/usr/bin/env bash
#
# release-linux.sh — Build a Linux release of NoteCove for distribution
#
# Run this on a Linux host AFTER the macOS release has already bumped and
# committed the version. The version is read from package.json — do not
# pass a bump keyword here.
#
# Usage:
#   ./scripts/release-linux.sh
#   ./scripts/release-linux.sh --nightly
#
# This script:
#   1. Reads the current version from package.json (no bump)
#   2. Downloads the embedding model if not already present
#   3. Builds the shared package
#   4. Builds the desktop app for Linux (AppImage + deb), for one arch (see LINUX_ARCH below)
#   5. Outputs the release artifacts directory
#
# Prerequisites:
#   - pnpm installed
#   - Electron build dependencies installed (libgtk, libnss, etc.)
#   - Run `pnpm install` first if node_modules are missing
#
# LINUX_ARCH (env var, optional): "x64" or "arm64" — which single arch to package.
# Defaults to the arch this script is actually running on (`uname -m`), since the
# native deps (better-sqlite3, sharp, @napi-rs/canvas) installed into node_modules only
# ever match the host's own arch — there is no cross-arch packaging from one install.
# electron-builder.json5's linux target now lists both x64 and arm64; this filters a
# single run down to one of them. release-linux-container.sh sets this per per-arch
# container (mirroring headless-sea-linux-build.sh's per-arch container pattern).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

NIGHTLY=false
if [[ "${1:-}" == "--nightly" ]]; then
  NIGHTLY=true
fi

if [[ "$NIGHTLY" == true ]]; then
  echo "=== NoteCove Linux Nightly Build ==="
  BASE_VERSION=$(node -p "require('./package.json').version")
  NEW_VERSION="${BASE_VERSION}-nightly.$(date +%Y%m%d)"
  echo "Nightly version: $NEW_VERSION"
else
  echo "=== NoteCove Linux Release Build ==="
  NEW_VERSION=$(node -p "require('./package.json').version")
  echo "Version: $NEW_VERSION"
fi
echo ""

case "${LINUX_ARCH:-$(uname -m)}" in
  x64 | x86_64) ARCH=x64 ;;
  arm64 | aarch64) ARCH=arm64 ;;
  *)
    echo "Unknown LINUX_ARCH/uname -m '${LINUX_ARCH:-$(uname -m)}' (expected x64/x86_64 or arm64/aarch64)" >&2
    exit 1
    ;;
esac
echo "Packaging arch: $ARCH"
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
# must not be rebuilt on Linux.
MPC_GYP="$REPO_ROOT/packages/mpc-native/binding.gyp"
mv "$MPC_GYP" "${MPC_GYP}.bak"
trap 'mv "${MPC_GYP}.bak" "$MPC_GYP" 2>/dev/null || true' EXIT

# Step 4: Package for Linux
echo "Packaging for Linux..."
ARCH_FLAG="--$ARCH"
if [[ "$NIGHTLY" == true ]]; then
  pnpm exec electron-builder --linux "$ARCH_FLAG" --publish never \
    --config.extraMetadata.version="$NEW_VERSION"
else
  pnpm exec electron-builder --linux "$ARCH_FLAG" --publish never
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
  echo "=== Linux nightly build complete ==="
else
  echo "=== Linux release build complete ==="
fi
echo ""
echo "Artifacts in: $RELEASE_DIR"
echo ""
ls -la "$RELEASE_DIR/" 2>/dev/null || echo "(release directory not found — check build output)"
echo ""

if [[ "$NIGHTLY" == false ]]; then
  echo "Next steps:"
  echo "  1. Test the build locally"
  echo "  2. Copy Linux artifacts to the macOS release dir (if building remotely):"
  echo "       scp <linux-host>:$RELEASE_DIR/*.AppImage <linux-host>:$RELEASE_DIR/*.deb \\"
  echo "           <linux-host>:$RELEASE_DIR/latest-linux.yml ./desktop-release/$NEW_VERSION/"
  echo "  3. Upload combined artifacts: ./scripts/upload-release.sh $NEW_VERSION"
fi
