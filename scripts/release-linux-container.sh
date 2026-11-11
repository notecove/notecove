#!/usr/bin/env bash
#
# release-linux-container.sh — Build the Linux release from macOS using podman (or docker)
#
# Exports the committed HEAD (git archive, so no macOS node_modules or
# uncommitted changes leak in), then builds each arch in its own container —
# mirroring headless-sea-linux-build.sh's per-arch container pattern, since
# native deps (better-sqlite3, sharp, @napi-rs/canvas) only resolve correct
# prebuilt binaries for the arch `pnpm install` actually runs under. Builds
# run sequentially (not in parallel) against the same extracted source tree:
# each container's own `pnpm install` overwrites node_modules for its arch
# before packaging, so there is nothing to gain from running them concurrently.
#
# Usage:
#   ./scripts/release-linux-container.sh [x64] [arm64]   (default: both)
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
mkdir -p "$WORK_DIR/src"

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
cp -R "desktop-release/." /out/
EOF

ARCHES=("$@")
if [ ${#ARCHES[@]} -eq 0 ]; then
  ARCHES=(x64 arm64)
fi

declare -A PLATFORM_FOR=( [x64]=linux/amd64 [arm64]=linux/arm64 )

mkdir -p "$REPO_ROOT/desktop-release/$VERSION"

for arch in "${ARCHES[@]}"; do
  platform="${PLATFORM_FOR[$arch]:-}"
  if [ -z "$platform" ]; then
    echo "Unknown arch '$arch' (expected x64 or arm64)" >&2
    exit 1
  fi
  out_dir="$WORK_DIR/out-$arch"
  mkdir -p "$out_dir"

  echo "=== building linux/$arch ($platform) ==="
  "$RUNTIME" run --rm --platform "$platform" \
    -e "LINUX_ARCH=$arch" \
    -v "$WORK_DIR/src:/src" \
    -v "$out_dir:/out" \
    -v "$WORK_DIR/build.sh:/build.sh:ro" \
    "$IMAGE" bash /build.sh
  echo "=== linux/$arch build OK ==="

  # Copy everything except latest-linux.yml — each per-arch invocation of
  # electron-builder only knows about its own arch's files, so merging the ymls
  # (below) instead of letting the last arch's copy silently clobber the others'
  # is what keeps the auto-updater aware of every arch's artifact.
  find "$out_dir/$VERSION" -maxdepth 1 -type f ! -name 'latest-linux.yml' \
    -exec cp {} "$REPO_ROOT/desktop-release/$VERSION/" \;
done

# Merge each arch's latest-linux.yml "files" list into one combined manifest, so the
# auto-updater sees every arch's artifact instead of only whichever arch built last.
MERGE_SCRIPT="$WORK_DIR/merge-yml.cjs"
cat > "$MERGE_SCRIPT" <<EOF
const fs = require('fs');
const path = require('path');
const yaml = require(require.resolve('js-yaml', { paths: ['$REPO_ROOT/packages/desktop'] }));

const version = '$VERSION';
const workDir = '$WORK_DIR';
const archDirs = JSON.parse(process.env.ARCH_DIRS_JSON);

let merged = null;
const allFiles = [];
for (const dir of archDirs) {
  const ymlPath = path.join(dir, version, 'latest-linux.yml');
  if (!fs.existsSync(ymlPath)) continue;
  const doc = yaml.load(fs.readFileSync(ymlPath, 'utf-8'));
  allFiles.push(...doc.files);
  if (!merged) merged = doc;
}
if (!merged) {
  console.error('No latest-linux.yml produced by any arch build');
  process.exit(1);
}
merged.files = allFiles;
fs.writeFileSync(
  path.join('$REPO_ROOT/desktop-release', version, 'latest-linux.yml'),
  yaml.dump(merged)
);
console.log('Merged latest-linux.yml files:', allFiles.map((f) => f.url).join(', '));
EOF

ARCH_DIR_LIST=()
for arch in "${ARCHES[@]}"; do
  ARCH_DIR_LIST+=("$WORK_DIR/out-$arch")
done
ARCH_DIRS_JSON="$(printf '%s\n' "${ARCH_DIR_LIST[@]}" | node -e "
const lines = require('fs').readFileSync(0, 'utf-8').split('\n').filter(Boolean);
process.stdout.write(JSON.stringify(lines));
")"
ARCH_DIRS_JSON="$ARCH_DIRS_JSON" node "$MERGE_SCRIPT"

# Container builds write 0600 files; the web server must be able to read them after upload
find "$REPO_ROOT/desktop-release/$VERSION" -type f -exec chmod 644 {} +

echo ""
echo "=== Linux artifacts copied to desktop-release/$VERSION/ ==="
ls -lh "$REPO_ROOT/desktop-release/$VERSION/" | grep -iE "linux|AppImage|\.deb|\.rpm|mcpb" || true
