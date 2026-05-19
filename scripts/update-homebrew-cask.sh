#!/usr/bin/env bash
#
# update-homebrew-cask.sh — Update the Homebrew tap cask for NoteCove
#
# Usage:
#   ./scripts/update-homebrew-cask.sh <version> <arm64_sha256> <x64_sha256>
#
# Example:
#   ./scripts/update-homebrew-cask.sh 1.0.7 abc123... def456...
#
# This script:
#   1. Updates tools/homebrew/notecove.rb in the main repo with new version + hashes
#   2. Clones (or pulls) github.com/notecove/homebrew-notecove into a temp dir
#   3. Copies the updated cask to Casks/notecove.rb in the tap repo
#   4. Commits "cask: update to v<version>" and pushes
#
# Prerequisites:
#   - github.com/notecove/homebrew-notecove must exist (create it once on GitHub)
#   - Push access to the tap repo (SSH key or GITHUB_TOKEN in environment)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CASK_SOURCE="$REPO_ROOT/tools/homebrew/notecove.rb"
TAP_REPO="git@github.com:notecove/homebrew-notecove.git"

VERSION="${1:-}"
ARM64_SHA256="${2:-}"
X64_SHA256="${3:-}"

if [[ -z "$VERSION" || -z "$ARM64_SHA256" || -z "$X64_SHA256" ]]; then
  echo "Usage: $0 <version> <arm64_sha256> <x64_sha256>"
  echo ""
  echo "Example:"
  echo "  $0 1.0.7 abc123... def456..."
  exit 1
fi

echo "=== Updating Homebrew Cask to v$VERSION ==="
echo ""

# --- Step 1: Update tools/homebrew/notecove.rb in the main repo ---
echo "Updating $CASK_SOURCE..."

cat > "$CASK_SOURCE" << CASK_EOF
# typed: strict
# frozen_string_literal: true

cask "notecove" do
  version "$VERSION"

  on_arm do
    sha256 "$ARM64_SHA256"

    url "https://notecove.io/updates/NoteCove-\#{version}-arm64.dmg"
  end
  on_intel do
    sha256 "$X64_SHA256"

    url "https://notecove.io/updates/NoteCove-\#{version}.dmg"
  end

  name "NoteCove"
  desc "Local-first notes and tasks that sync through your own cloud storage"
  homepage "https://notecove.io/"

  app "NoteCove.app"

  zap trash: [
    "~/Library/Application Support/NoteCove",
    "~/Library/Application Support/Notecove",
    "~/Library/Caches/com.notecove.desktop",
    "~/Library/Logs/NoteCove",
    "~/Library/Preferences/com.notecove.desktop.plist",
    "~/Library/Saved Application State/com.notecove.desktop.savedState",
  ]
end
CASK_EOF

echo "  Updated: $CASK_SOURCE"
echo ""

# --- Step 2: Clone/pull the tap repo ---
TAP_WORKDIR="$(mktemp -d)"
trap 'rm -rf "$TAP_WORKDIR"' EXIT

echo "Cloning tap repo..."
# Prefer SSH; fall back to HTTPS (e.g. in CI with GITHUB_TOKEN)
if git clone "$TAP_REPO" "$TAP_WORKDIR/tap" 2>/dev/null; then
  echo "  Cloned via SSH"
elif [[ -n "${GITHUB_TOKEN:-}" ]]; then
  HTTPS_WITH_TOKEN="https://${GITHUB_TOKEN}@github.com/notecove/homebrew-notecove.git"
  git clone "$HTTPS_WITH_TOKEN" "$TAP_WORKDIR/tap"
  echo "  Cloned via HTTPS (GITHUB_TOKEN)"
else
  echo "Error: Could not clone $TAP_REPO"
  echo "  - Ensure SSH key has push access to github.com/notecove/homebrew-notecove"
  echo "  - Or set GITHUB_TOKEN env var for HTTPS access"
  exit 1
fi

# --- Step 3: Copy updated cask into tap repo ---
mkdir -p "$TAP_WORKDIR/tap/Casks"
cp "$CASK_SOURCE" "$TAP_WORKDIR/tap/Casks/notecove.rb"

# --- Step 4: Commit and push ---
cd "$TAP_WORKDIR/tap"

git config user.email "hello@notecove.io"
git config user.name "NoteCove Release Bot"

git add Casks/notecove.rb

if git diff --cached --quiet; then
  echo "Tap repo already up to date — nothing to commit."
else
  git commit -m "cask: update to v${VERSION}"
  git push origin HEAD
  echo ""
  echo "  Pushed cask update to github.com/notecove/homebrew-notecove"
fi

echo ""
echo "=== Homebrew cask updated to v$VERSION ==="
echo ""
echo "Users can install with:"
echo "  brew tap notecove/notecove"
echo "  brew install --cask notecove"
echo ""
echo "Or in one command:"
echo "  brew install --cask notecove/notecove/notecove"
