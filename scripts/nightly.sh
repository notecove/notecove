#!/usr/bin/env bash
#
# nightly.sh — Unattended nightly build of the NoteCove desktop app (macOS arm64)
#
# Builds NIGHTLY_REF (default: local `main`) in a dedicated detached worktree so
# it never touches your working checkouts, notarizes it, and publishes the DMG to
# ~/NoteCoveNightly/builds/.
#
# Usage:
#   ./scripts/nightly.sh                 # run a build now
#   ./scripts/install-nightly-schedule.sh   # schedule it nightly via launchd
#
# Config (env vars, or ~/.config/notecove-nightly.env which is sourced if present):
#   APPLE_ID                      Apple Developer email (required for notarization)
#   APPLE_APP_SPECIFIC_PASSWORD   App-specific password (required for notarization)
#   APPLE_TEAM_ID                 Defaults to the Developer ID team below
#   NIGHTLY_REF                   Git ref to build (default: main)
#   NIGHTLY_ROOT                  Output root (default: ~/NoteCoveNightly)
#   NIGHTLY_KEEP                  Number of builds to keep (default: 7)
#
# Output:
#   $NIGHTLY_ROOT/builds/<version>-<sha>/NoteCove-*.dmg (+ .zip)
#   $NIGHTLY_ROOT/latest -> newest build dir
#   $NIGHTLY_ROOT/logs/<timestamp>.log

set -euo pipefail

CONFIG="${NIGHTLY_CONFIG:-$HOME/.config/notecove-nightly.env}"
if [[ -f "$CONFIG" ]]; then
  # shellcheck disable=SC1090
  set -a && source "$CONFIG" && set +a
fi

# Source repo = the checkout this script lives in (used only to create the worktree)
SOURCE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REF="${NIGHTLY_REF:-main}"
ROOT="${NIGHTLY_ROOT:-$HOME/NoteCoveNightly}"
KEEP="${NIGHTLY_KEEP:-7}"
export APPLE_TEAM_ID="${APPLE_TEAM_ID:-29MP97KQH3}"

WORKTREE="$ROOT/src"
BUILDS="$ROOT/builds"
LOGS="$ROOT/logs"
LOCK="$ROOT/.lock"
mkdir -p "$BUILDS" "$LOGS"

LOG="$LOGS/$(date +%Y%m%d-%H%M%S).log"
exec > >(cat >"$LOG") 2>&1

notify() {
  osascript -e "display notification \"$1\" with title \"NoteCove nightly\"" >/dev/null 2>&1 || true
}

if ! mkdir "$LOCK" 2>/dev/null; then
  echo "Another nightly build is running ($LOCK exists). Exiting."
  exit 0
fi

on_exit() {
  local code=$?
  rmdir "$LOCK" 2>/dev/null || true
  if [[ $code -ne 0 ]]; then
    notify "Build FAILED — see $LOG"
    echo "=== FAILED (exit $code) ==="
  fi
}
trap on_exit EXIT

echo "=== NoteCove nightly: $(date) ==="

if [[ -z "${APPLE_ID:-}" || -z "${APPLE_APP_SPECIFIC_PASSWORD:-}" ]]; then
  echo "Error: notarization needs APPLE_ID and APPLE_APP_SPECIFIC_PASSWORD."
  echo "Put them in $CONFIG (chmod 600):"
  echo "  APPLE_ID=you@example.com"
  echo "  APPLE_APP_SPECIFIC_PASSWORD=xxxx-xxxx-xxxx-xxxx"
  exit 1
fi

# Step 1: dedicated detached worktree at the requested ref
cd "$SOURCE_REPO"
SHA="$(git rev-parse --short "$REF")"
FULL_SHA="$(git rev-parse "$REF")"
if [[ ! -d "$WORKTREE" ]]; then
  git worktree add --detach "$WORKTREE" "$FULL_SHA"
else
  git -C "$WORKTREE" checkout --detach --force "$FULL_SHA"
  git -C "$WORKTREE" clean -fdx -e node_modules -e 'packages/*/node_modules' \
    -e packages/desktop/resources -e packages/desktop/bin -q
fi
cd "$WORKTREE"
echo "Building $REF @ $SHA"

# Step 2: dependencies + OCR helper (not covered by desktop's prebuild)
pnpm install --frozen-lockfile
bash packages/desktop/scripts/build-ocr-binary.sh

# Step 3: build + package. release.sh --nightly handles version, shared/desktop/CLI
# builds and electron-builder; NIGHTLY_ARCH limits it to this machine's target arch.
NIGHTLY_ARCH=arm64 ./scripts/release.sh --nightly

# Step 4: publish
BASE_VERSION="$(node -p "require('./package.json').version")"
VERSION="${BASE_VERSION}-nightly.$(date +%Y%m%d)"
OUT="$BUILDS/${VERSION}-${SHA}"
rm -rf "$OUT"
mkdir -p "$OUT"
cp "$WORKTREE/desktop-release/$VERSION/"*.dmg "$OUT/"
cp "$WORKTREE/desktop-release/$VERSION/"*arm64*.zip "$OUT/" 2>/dev/null || true
ln -sfn "$OUT" "$ROOT/latest"

# Step 5: prune old builds and logs
ls -1dt "$BUILDS"/*/ | tail -n +"$((KEEP + 1))" | xargs -I{} rm -rf {} 2>/dev/null || true
ls -1t "$LOGS"/*.log | tail -n +"$((KEEP * 2 + 1))" | xargs -I{} rm -f {} 2>/dev/null || true
rm -rf "$WORKTREE/desktop-release"

echo "=== Done: $OUT ==="
ls -la "$OUT"
notify "Built $VERSION ($SHA)"
