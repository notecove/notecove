#!/usr/bin/env bash
#
# release-linux-container.sh — Build the Linux release from macOS using podman (or docker)
#
# Exports the committed HEAD (git archive, so no macOS node_modules or
# uncommitted changes leak in), runs scripts/release-linux.sh inside a
# linux/amd64 node container, and copies the artifacts into
# desktop-release/<version>/ in this repo.
#
# Usage:
#   ./scripts/release-linux-container.sh
#   pnpm release:linux
#
# Prerequisites:
#   - podman (machine running) or docker
#   - The release version already bumped and committed (version is read from package.json)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

IMAGE="${NOTECOVE_LINUX_IMAGE:-node:24-bookworm}"

if command -v podman >/dev/null 2>&1; then
  RUNTIME=podman
elif command -v docker >/dev/null 2>&1; then
  RUNTIME=docker
else
  echo "Error: neither podman nor docker found" >&2
  exit 1
fi

VERSION=$(node -p "require('./package.json').version")
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/notecove-linux-release.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT
mkdir -p "$WORK_DIR/src" "$WORK_DIR/out"

echo "=== NoteCove Linux release build (container: $RUNTIME, $IMAGE) ==="
echo "Version: $VERSION (from committed HEAD)"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Warning: uncommitted changes are NOT included in the container build"
fi
echo ""

git archive HEAD | tar -x -C "$WORK_DIR/src"

cat > "$WORK_DIR/build.sh" <<'EOF'
set -euo pipefail
corepack enable
cd /src
pnpm install --frozen-lockfile
bash ./scripts/release-linux.sh
cp -R desktop-release/. /out/
EOF

"$RUNTIME" run --rm --platform linux/amd64 \
  -v "$WORK_DIR/src:/src" \
  -v "$WORK_DIR/out:/out" \
  -v "$WORK_DIR/build.sh:/build.sh:ro" \
  "$IMAGE" bash /build.sh

mkdir -p "$REPO_ROOT/desktop-release"
cp -R "$WORK_DIR/out/." "$REPO_ROOT/desktop-release/"
# Container builds write 0600 files; the web server must be able to read them after upload
find "$REPO_ROOT/desktop-release/$VERSION" -type f -exec chmod 644 {} +

echo ""
echo "=== Linux artifacts copied to desktop-release/$VERSION/ ==="
ls -lh "$REPO_ROOT/desktop-release/$VERSION/" | grep -iE "linux|AppImage|\.deb|\.rpm|mcpb" || true
