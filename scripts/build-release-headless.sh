#!/usr/bin/env bash
#
# build-release-headless.sh — Build headless daemon SEA release tarballs for every
# supported target, ready for upload-headless-release.sh.
#
# Usage:
#   ./scripts/build-release-headless.sh [darwin-arm64] [linux-x64] [linux-arm64]
#   (default: all three)
#
# darwin-arm64 is built natively here (must run on an Apple Silicon Mac — there is no
# cross-arch path to it from Linux, and macOS x64 is rejected everywhere as a headless
# target: see ADR notes in resolve-node-binary.ts). linux-x64/linux-arm64 are built via
# scripts/headless-sea-linux-build.sh's per-arch podman containers (requires podman).
#
# Output: headless-release/{version}/tarballs/notecove-headless-{version}-{platform}-{arch}.tar.gz
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Root package.json is the canonical version source (see tools/version-sync.js) that
# CLI_VERSION itself is synced from — read from there, not a synced copy, so a release
# tarball's version can never drift from what the CLI embeds.
VERSION="$(node -p "require('$REPO_ROOT/package.json').version")"
OUT_ROOT="$REPO_ROOT/headless-release/$VERSION"
TARBALL_DIR="$OUT_ROOT/tarballs"

TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
  TARGETS=(darwin-arm64 linux-x64 linux-arm64)
fi

mkdir -p "$TARBALL_DIR"

# @notecove/cli's dist/ (tsc output) backs its package.json "./lib" export, which
# desktop's headless-install IPC handlers (remote-cli-install-handlers.ts,
# remote-headless-install-handlers.ts) consume. The headless SEA bundles below pull
# the daemon straight from source via esbuild and don't touch dist/, but keep it
# built here too so a stale/missing dist never silently diverges from this release.
pnpm --filter @notecove/cli build

package_target() {
  local platform="$1"
  local arch="$2"
  local src_dir="$3"
  local tarball="$TARBALL_DIR/notecove-headless-$VERSION-$platform-$arch.tar.gz"
  echo "=== packaging $platform/$arch -> $tarball ==="
  tar -czpf "$tarball" -C "$src_dir" .
}

build_darwin_arm64() {
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "Error: darwin-arm64 must be built on a Mac (no cross-arch path from Linux)." >&2
    exit 1
  fi
  echo "=== building darwin/arm64 ==="
  pnpm --filter @notecove/desktop run build:headless-sea -- --target-arch arm64
  package_target darwin arm64 "$OUT_ROOT/darwin-arm64"
}

LINUX_ARCHES=()
for target in "${TARGETS[@]}"; do
  case "$target" in
    darwin-arm64) build_darwin_arm64 ;;
    linux-x64) LINUX_ARCHES+=(x64) ;;
    linux-arm64) LINUX_ARCHES+=(arm64) ;;
    *)
      echo "Unknown target '$target' (expected darwin-arm64, linux-x64, or linux-arm64)" >&2
      exit 1
      ;;
  esac
done

if [ ${#LINUX_ARCHES[@]} -gt 0 ]; then
  echo "=== building linux: ${LINUX_ARCHES[*]} ==="
  bash "$REPO_ROOT/scripts/headless-sea-linux-build.sh" "${LINUX_ARCHES[@]}"
  for arch in "${LINUX_ARCHES[@]}"; do
    package_target linux "$arch" "$OUT_ROOT/linux-$arch/run"
  done
fi

echo ""
echo "=== done: $TARBALL_DIR ==="
ls -lh "$TARBALL_DIR"
