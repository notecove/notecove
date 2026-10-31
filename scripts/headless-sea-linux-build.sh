#!/usr/bin/env bash
# Builds the headless SEA binary (packages/desktop/scripts/build-headless-sea.ts) for both
# Linux architectures, each in its own `node:24-bookworm` container so native addons
# (better-sqlite3, @mongodb-js/zstd, sqlite-vec) are compiled against that arch's actual
# glibc/ABI rather than cross-compiled from the host.
#
# Mirrors the per-arch container pattern used by the old electron-builder Linux verify
# script: tar-copy the working tree into a scratch dir (skipping heavy/generated dirs),
# mount it read-write at /src, run the build inside the container, then copy the result
# out. Finishes by running the produced binary in a SEPARATE, bare `debian:bookworm-slim`
# container with no Node.js installed at all, as definitive proof the binary carries its
# own runtime and has zero system dependency.
#
# Usage: scripts/headless-sea-linux-build.sh [x64] [arm64]   (default: both)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(node -p "require('$REPO_ROOT/packages/desktop/package.json').version")"
OUT_ROOT="$REPO_ROOT/headless-release/$VERSION"
# Must live under /Users (this host's podman machine only shares /Users into its VM; a
# bind mount of an unshared path like /tmp fails with "Error: statfs <path>: no such
# file or directory" even though the file exists on the host) but must NOT live inside
# $REPO_ROOT: the staging step below tars the whole repo tree, and a scratch dir nested
# inside it gets tarred into itself recursively, exploding until the disk fills up.
WORK_ROOT="$(mktemp -d "$(dirname "$REPO_ROOT")/.headless-sea-linux-build.XXXXXX")"
trap 'rm -rf "$WORK_ROOT"' EXIT

ARCHES=("$@")
if [ ${#ARCHES[@]} -eq 0 ]; then
  ARCHES=(x64 arm64)
fi

echo "=== staging working tree copy (excluding node_modules/dist/build output) ==="
SRC_DIR="$WORK_ROOT/src"
mkdir -p "$SRC_DIR"
tar -c \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='*/node_modules' \
  --exclude='dist' \
  --exclude='dist-electron' \
  --exclude='headless-release' \
  --exclude='desktop-release' \
  --exclude='.headless-sea-build' \
  --exclude='.headless-sea-linux-build.*' \
  -C "$REPO_ROOT" . | tar -x -C "$SRC_DIR"

cat > "$WORK_ROOT/build.sh" <<'EOF'
set -euo pipefail
corepack enable
cd /src
pnpm install --frozen-lockfile
pnpm --filter @notecove/shared build
cd packages/desktop
pnpm exec tsx scripts/build-headless-sea.ts --out /out/run

# Pre-create a smoke-test profile now, while Node is still available -- the later
# bare-container validation step has no Node.js at all, by design.
mkdir -p /out/run/data
node -e "
const { createEmptyProfilesConfig, createProfile } = require('/src/packages/shared/dist/cjs/profiles/types.js');
const fs = require('fs');
const cfg = createEmptyProfilesConfig();
const p = createProfile('smoketest', false, 'local');
cfg.profiles.push(p);
cfg.defaultProfileId = p.id;
cfg.skipPicker = true;
fs.writeFileSync('/out/run/data/profiles.json', JSON.stringify(cfg, null, 2));
"
EOF

declare -A PLATFORM_FOR=( [x64]=linux/amd64 [arm64]=linux/arm64 )

# Run each arch's build in the foreground, one at a time -- this whole script is itself
# invoked as a single long-running foreground command, so there is nothing to gain (and
# correctness to lose, re: job-control edge cases with disowned background PIDs) from
# backgrounding podman here too.
for arch in "${ARCHES[@]}"; do
  platform="${PLATFORM_FOR[$arch]:-}"
  if [ -z "$platform" ]; then
    echo "Unknown arch '$arch' (expected x64 or arm64)" >&2
    exit 1
  fi
  out_dir="$OUT_ROOT/linux-$arch"
  rm -rf "$out_dir"
  mkdir -p "$out_dir"

  echo "=== building $arch ($platform) -> $out_dir ==="
  podman run --rm --platform "$platform" \
    -v "$SRC_DIR:/src:rw" \
    -v "$WORK_ROOT/build.sh:/build.sh:ro" \
    -v "$out_dir:/out:rw" \
    node:24-bookworm bash /build.sh
  echo "=== $arch build OK ==="
done

for arch in "${ARCHES[@]}"; do
  platform="${PLATFORM_FOR[$arch]}"
  out_dir="$OUT_ROOT/linux-$arch"
  echo "=== bare-container validation for $arch (zero Node.js installed) ==="
  podman run --rm --platform "$platform" \
    -v "$out_dir/run:/app:ro" \
    debian:bookworm-slim bash -c '
      set -euo pipefail
      if command -v node >/dev/null 2>&1; then
        echo "Node.js is present in the bare container -- validation is meaningless" >&2
        exit 1
      fi
      cp -r /app /tmp/run
      mkdir -p /tmp/run/data
      cd /tmp/run
      ./notecove-headless --data-dir /tmp/run/data --profile smoketest > /tmp/run/data/smoke.log 2>&1 &
      dpid=$!
      for _ in $(seq 1 10); do
        grep -q "Daemon ready" /tmp/run/data/smoke.log 2>/dev/null && break
        sleep 1
      done
      if grep -q "Daemon ready" /tmp/run/data/smoke.log; then
        echo "BARE_CONTAINER_SEA_PASS ($0)"
      else
        echo "BARE_CONTAINER_SEA_FAIL"
        cat /tmp/run/data/smoke.log
        kill "$dpid" 2>/dev/null || true
        exit 1
      fi
      kill "$dpid" 2>/dev/null || true
    ' "$arch"
done

echo "=== all Linux SEA builds + bare-container validation passed: $OUT_ROOT ==="
