#!/usr/bin/env bash
#
# upload-headless-release.sh — Upload headless daemon release tarballs to the update
# server, so `notecove install-headless` can download a published release instead of
# requiring a monorepo checkout + podman/Xcode to build one on demand.
#
# Usage:
#   ./scripts/upload-headless-release.sh <version> <destination>
#
# Example:
#   ./scripts/upload-headless-release.sh 1.4.0 user@server:/var/www/notecove.com/updates/headless/
#   ./scripts/upload-headless-release.sh 1.4.0 /local/path/to/updates/headless/
#
# Reads tarballs from headless-release/{version}/tarballs/ (produced by
# build-release-headless.sh), computes each one's sha256, and generates
# headless-latest.json — the manifest packages/cli/src/headless-install/download-
# release.ts fetches to resolve a matching release for the running CLI's own version.
#
# The update server directory structure should be:
#   updates/headless/
#     headless-latest.json
#     notecove-headless-1.4.0-darwin-arm64.tar.gz
#     notecove-headless-1.4.0-linux-x64.tar.gz
#     notecove-headless-1.4.0-linux-arm64.tar.gz
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="${REPO_ROOT_OVERRIDE:-$(cd "$SCRIPT_DIR/.." && pwd)}"

VERSION="${1:-}"
DEST="${2:-}"

if [[ -z "$VERSION" || -z "$DEST" ]]; then
  echo "Usage: $0 <version> <destination>"
  echo ""
  echo "Examples:"
  echo "  $0 1.4.0 user@server:/var/www/notecove.com/updates/headless/"
  echo "  $0 1.4.0 /local/path/to/updates/headless/"
  exit 1
fi

TARBALL_DIR="$REPO_ROOT/headless-release/$VERSION/tarballs"

if [[ ! -d "$TARBALL_DIR" ]]; then
  echo "Error: tarball directory not found: $TARBALL_DIR"
  echo "Run ./scripts/build-release-headless.sh first"
  exit 1
fi

sha256_file() {
  if [[ "$(uname)" == "Darwin" ]]; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    sha256sum "$1" | awk '{print $1}'
  fi
}

file_size() {
  if [[ "$(uname)" == "Darwin" ]]; then
    stat -f%z "$1"
  else
    stat -c%s "$1"
  fi
}

echo "=== Uploading headless release v$VERSION ==="
echo "Source: $TARBALL_DIR"
echo "Destination: $DEST"
echo ""

# Canonical target list — matches build-release-headless.sh's TARGETS. Iterating this
# (rather than reverse-parsing "{platform}-{arch}" back out of each tarball's filename)
# means a filename that happens to contain an extra "-" can never be mis-split into the
# wrong platform/arch key.
TARGETS=(darwin-arm64 linux-x64 linux-arm64)

FILES_TO_UPLOAD=()
MANIFEST_ROWS=()

for key in "${TARGETS[@]}"; do
  tarball="$TARBALL_DIR/notecove-headless-$VERSION-$key.tar.gz"
  if [[ ! -f "$tarball" ]]; then
    echo "  (skipping $key: no tarball found)"
    continue
  fi
  FILES_TO_UPLOAD+=("$tarball")
  name="$(basename "$tarball")"
  sha256="$(sha256_file "$tarball")"
  size="$(file_size "$tarball")"
  echo "  $name  ($key, $size bytes, sha256 $sha256)"
  MANIFEST_ROWS+=("$key"$'\t'"$name"$'\t'"$size"$'\t'"$sha256")
done

if [[ ${#FILES_TO_UPLOAD[@]} -eq 0 ]]; then
  echo "Error: no headless tarballs found in $TARBALL_DIR"
  exit 1
fi

RELEASE_DATE="$(date -u +"%Y-%m-%dT%H:%M:%S.000Z")"
MANIFEST_FILE="$TARBALL_DIR/headless-latest.json"

if command -v python3 &>/dev/null; then
  # Build the JSON from structured rows via python3's json module, rather than
  # string-concatenating it in bash — the only bash-side quoting risk is $VERSION and
  # $RELEASE_DATE, both of which are already-trusted values this script computed itself.
  printf '%s\n' "${MANIFEST_ROWS[@]}" | python3 -c "
import json, sys

platforms = {}
for line in sys.stdin:
    line = line.rstrip('\n')
    if not line:
        continue
    key, name, size, sha256 = line.split('\t')
    platforms[key] = {'file': name, 'size': int(size), 'sha256': sha256}

manifest = {'version': '$VERSION', 'releaseDate': '$RELEASE_DATE', 'platforms': platforms}
with open('$MANIFEST_FILE', 'w') as f:
    json.dump(manifest, f, indent=2)
    f.write('\n')
"
else
  MANIFEST_JSON="{\"version\":\"$VERSION\",\"releaseDate\":\"$RELEASE_DATE\",\"platforms\":{"
  FIRST_ENTRY=true
  for row in "${MANIFEST_ROWS[@]}"; do
    IFS=$'\t' read -r key name size sha256 <<< "$row"
    $FIRST_ENTRY || MANIFEST_JSON+=","
    MANIFEST_JSON+="\"$key\":{\"file\":\"$name\",\"size\":$size,\"sha256\":\"$sha256\"}"
    FIRST_ENTRY=false
  done
  MANIFEST_JSON+="}}"
  echo "$MANIFEST_JSON" > "$MANIFEST_FILE"
fi
FILES_TO_UPLOAD+=("$MANIFEST_FILE")
echo ""
echo "  Generated: headless-latest.json"

# Sign the manifest so download-release.ts can verify it before trusting its checksums
# (see packages/cli/src/headless-install/release-signing.ts). The private key lives
# outside the repo and is never committed.
SIGNING_KEY_FILE="${RELEASE_SIGNING_KEY_FILE:-$HOME/.notecove-release-signing-key.pem}"
if [[ ! -f "$SIGNING_KEY_FILE" ]]; then
  echo "Error: release signing private key not found at $SIGNING_KEY_FILE" >&2
  echo "Generate one with scripts/generate-release-signing-key.cjs, or point" >&2
  echo "RELEASE_SIGNING_KEY_FILE at an existing one." >&2
  exit 1
fi
SIG_FILE="$MANIFEST_FILE.sig"
MLDSA_SIG_FILE="$MANIFEST_FILE.sig.mldsa65"

# ML-DSA (post-quantum) signing is optional during the soft-rollout: when
# ML_DSA_SIGNING_KEY_FILE is unset, this behaves exactly as before (ed25519-only), and
# download-release.ts falls back gracefully when a client sees no sidecar signature.
if [[ -n "${ML_DSA_SIGNING_KEY_FILE:-}" ]]; then
  if [[ ! -f "$ML_DSA_SIGNING_KEY_FILE" ]]; then
    echo "Error: ML_DSA_SIGNING_KEY_FILE is set but not found: $ML_DSA_SIGNING_KEY_FILE" >&2
    exit 1
  fi
  node "$SCRIPT_DIR/sign-release-manifest.cjs" "$MANIFEST_FILE" "$SIGNING_KEY_FILE" "$ML_DSA_SIGNING_KEY_FILE" \
    > "$TARBALL_DIR/sign-output.tmp"
  head -n1 "$TARBALL_DIR/sign-output.tmp" > "$SIG_FILE"
  tail -n+2 "$TARBALL_DIR/sign-output.tmp" > "$MLDSA_SIG_FILE"
  rm -f "$TARBALL_DIR/sign-output.tmp"
  FILES_TO_UPLOAD+=("$SIG_FILE" "$MLDSA_SIG_FILE")
  echo "  Generated: headless-latest.json.sig, headless-latest.json.sig.mldsa65"
else
  node "$SCRIPT_DIR/sign-release-manifest.cjs" "$MANIFEST_FILE" "$SIGNING_KEY_FILE" > "$SIG_FILE"
  FILES_TO_UPLOAD+=("$SIG_FILE")
  echo "  Generated: headless-latest.json.sig"
fi
echo ""

if [[ "$DEST" == s3://* ]]; then
  echo "Uploading to S3..."
  for f in "${FILES_TO_UPLOAD[@]}"; do
    aws s3 cp "$f" "$DEST$(basename "$f")"
  done
elif [[ "$DEST" == *:* ]]; then
  echo "Uploading via rsync (SSH)..."
  rsync -avz --progress -- "${FILES_TO_UPLOAD[@]}" "$DEST"
else
  echo "Copying to local path..."
  mkdir -p "$DEST"
  cp -v -- "${FILES_TO_UPLOAD[@]}" "$DEST"
fi

echo ""
echo "=== Upload complete ==="
echo ""
echo "Verify the update server:"
echo "  curl -s ${DEST}headless-latest.json | python3 -m json.tool"
