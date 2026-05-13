#!/usr/bin/env bash
#
# test-release-scripts.sh — Integration tests for upload-release.sh and rollback-release.sh
#
# Usage:
#   ./scripts/test-release-scripts.sh
#
# Runs against local temp directories (no server or network required).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASS=0
FAIL=0

# ─── helpers ────────────────────────────────────────────────────────────────

GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

pass() { echo -e "${GREEN}PASS${NC} $1"; PASS=$((PASS + 1)); }
fail() { echo -e "${RED}FAIL${NC} $1"; FAIL=$((FAIL + 1)); }

assert_file_exists() {
  local desc="$1" path="$2"
  if [[ -f "$path" ]]; then pass "$desc"; else fail "$desc (missing: $path)"; fi
}

assert_file_missing() {
  local desc="$1" path="$2"
  if [[ ! -f "$path" ]]; then pass "$desc"; else fail "$desc (should not exist: $path)"; fi
}

assert_exit_nonzero() {
  local desc="$1"
  shift
  if ! "$@" &>/dev/null; then pass "$desc"; else fail "$desc (expected non-zero exit)"; fi
}

assert_content_contains() {
  local desc="$1" path="$2" pattern="$3"
  if grep -q "$pattern" "$path" 2>/dev/null; then pass "$desc"; else fail "$desc (pattern '$pattern' not found in $path)"; fi
}

# ─── test setup helpers ────────────────────────────────────────────────────

make_mock_release_dir() {
  local version="$1" release_dir="$2"
  mkdir -p "$release_dir"
  # Minimal dummy files (not real binaries — just text stubs for testing)
  echo "dummy arm64 dmg" > "$release_dir/NoteCove-${version}-arm64.dmg"
  echo "dummy x64 dmg"   > "$release_dir/NoteCove-${version}.dmg"
  echo "dummy universal dmg" > "$release_dir/NoteCove-${version}-universal.dmg"
  echo "dummy appimage"  > "$release_dir/NoteCove-${version}-x86_64.AppImage"
  cat > "$release_dir/latest-mac.yml" << EOF
version: ${version}
releaseDate: '2026-01-01T00:00:00.000Z'
path: NoteCove-${version}-arm64.dmg
sha512: abc123
size: 100
EOF
  cat > "$release_dir/latest-linux.yml" << EOF
version: ${version}
path: NoteCove-${version}-x86_64.AppImage
sha512: def456
size: 200
EOF
}

make_mock_server_dir() {
  local old_version="$1" server_dir="$2"
  mkdir -p "$server_dir"
  cat > "$server_dir/downloads.json" << EOF
{
  "version": "${old_version}",
  "releaseDate": "2025-12-01T00:00:00.000Z",
  "baseUrl": "/updates/",
  "downloads": {
    "mac-arm64": {"url": "NoteCove-${old_version}-arm64.dmg", "size": 999}
  }
}
EOF
  echo "old-mac-yml" > "$server_dir/latest-mac.yml"
  echo "old-linux-yml" > "$server_dir/latest-linux.yml"
}

# ─── test suite: upload-release.sh backup behavior ─────────────────────────

test_upload_backup() {
  echo ""
  echo "=== upload-release.sh backup tests ==="

  local version="9.9.9"
  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  local release_dir="$tmp_root/desktop-release/$version"
  local server_dir="$tmp_root/server"
  local last_upload_dir="$REPO_ROOT/scripts/last-upload"

  make_mock_release_dir "$version" "$release_dir"
  make_mock_server_dir "9.9.8" "$server_dir"

  # Override REPO_ROOT in the upload script by setting DESKTOP_RELEASE_ROOT and LAST_UPLOAD_DIR env vars
  # The script uses REPO_ROOT internally — we pass it via env
  REPO_ROOT_OVERRIDE="$tmp_root" \
  LAST_UPLOAD_DIR_OVERRIDE="$tmp_root/last-upload" \
    "$REPO_ROOT/scripts/upload-release.sh" "$version" "$server_dir/" 2>/dev/null || true

  # Backup dir should exist under the release dir
  local backup_parent="$release_dir/pre-upload-backup"
  if [[ -d "$backup_parent" ]]; then
    local backup_dirs=("$backup_parent"/*)
    local backup_dir="${backup_dirs[0]:-}"
    assert_file_exists "backup: downloads.json saved before upload" "$backup_dir/downloads.json"
    assert_file_exists "backup: latest-mac.yml saved before upload" "$backup_dir/latest-mac.yml"
    assert_file_exists "backup: latest-linux.yml saved before upload" "$backup_dir/latest-linux.yml"
    assert_content_contains "backup: downloads.json contains old version" "$backup_dir/downloads.json" "9.9.8"
  else
    fail "backup: pre-upload-backup dir was not created"
    fail "backup: downloads.json saved before upload (parent missing)"
    fail "backup: latest-mac.yml saved before upload (parent missing)"
    fail "backup: latest-linux.yml saved before upload (parent missing)"
  fi

  # last-upload dir should be updated
  local lu_dir="$tmp_root/last-upload"
  assert_file_exists "last-upload: downloads.json updated after upload" "$lu_dir/downloads.json"
  assert_file_exists "last-upload: latest-mac.yml updated after upload" "$lu_dir/latest-mac.yml"
  assert_file_exists "last-upload: latest-linux.yml updated after upload" "$lu_dir/latest-linux.yml"
  if [[ -f "$lu_dir/downloads.json" ]]; then
    assert_content_contains "last-upload: downloads.json contains new version" "$lu_dir/downloads.json" "9.9.9"
  fi
}

test_upload_backup_first_upload() {
  echo ""
  echo "=== upload-release.sh backup (first upload, no existing server files) ==="

  local version="9.9.9"
  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  local release_dir="$tmp_root/desktop-release/$version"
  local server_dir="$tmp_root/empty-server"

  make_mock_release_dir "$version" "$release_dir"
  mkdir -p "$server_dir"
  # server_dir has NO existing manifests — simulates first upload

  # Should succeed without error (graceful skip of backup)
  if REPO_ROOT_OVERRIDE="$tmp_root" \
     LAST_UPLOAD_DIR_OVERRIDE="$tmp_root/last-upload" \
       "$REPO_ROOT/scripts/upload-release.sh" "$version" "$server_dir/" 2>/dev/null; then
    pass "first-upload: completes successfully with empty server"
  else
    fail "first-upload: should not fail when server has no existing manifests"
  fi
}

# ─── test suite: rollback-release.sh ───────────────────────────────────────

test_rollback_happy_path() {
  echo ""
  echo "=== rollback-release.sh happy path ==="

  local version="9.9.8"
  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  local release_dir="$tmp_root/desktop-release/$version"
  local server_dir="$tmp_root/server"

  # Set up a "previous" release dir with manifests
  mkdir -p "$release_dir"
  echo '{"version":"9.9.8","baseUrl":"/updates/","releaseDate":"2025-12-01T00:00:00.000Z","downloads":{}}' \
    > "$release_dir/downloads.json"
  echo "old-mac-yml-content" > "$release_dir/latest-mac.yml"
  echo "old-linux-yml-content" > "$release_dir/latest-linux.yml"

  mkdir -p "$server_dir"
  echo "current bad content" > "$server_dir/downloads.json"

  REPO_ROOT_OVERRIDE="$tmp_root" \
    "$REPO_ROOT/scripts/rollback-release.sh" "$version" "$server_dir/" 2>/dev/null || true

  assert_file_exists "rollback: downloads.json restored to server" "$server_dir/downloads.json"
  assert_content_contains "rollback: downloads.json has old version" "$server_dir/downloads.json" "9.9.8"
  assert_file_exists "rollback: latest-mac.yml restored to server" "$server_dir/latest-mac.yml"
  assert_content_contains "rollback: latest-mac.yml has old content" "$server_dir/latest-mac.yml" "old-mac-yml-content"
  assert_file_exists "rollback: latest-linux.yml restored to server" "$server_dir/latest-linux.yml"
}

test_rollback_missing_version_dir() {
  echo ""
  echo "=== rollback-release.sh: missing version dir ==="

  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  assert_exit_nonzero "rollback: exits non-zero when version dir missing" \
    env REPO_ROOT_OVERRIDE="$tmp_root" \
      "$REPO_ROOT/scripts/rollback-release.sh" "0.0.0" "$tmp_root/server/"
}

test_rollback_missing_manifest_files() {
  echo ""
  echo "=== rollback-release.sh: missing manifest files in version dir ==="

  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  # Version dir exists but has no manifests
  mkdir -p "$tmp_root/desktop-release/0.0.1"

  assert_exit_nonzero "rollback: exits non-zero when manifest files missing" \
    env REPO_ROOT_OVERRIDE="$tmp_root" \
      "$REPO_ROOT/scripts/rollback-release.sh" "0.0.1" "$tmp_root/server/"
}

# ─── run all tests ─────────────────────────────────────────────────────────

main() {
  echo "Running release script integration tests..."

  test_upload_backup
  test_upload_backup_first_upload
  test_rollback_happy_path
  test_rollback_missing_version_dir
  test_rollback_missing_manifest_files

  echo ""
  echo "Results: ${PASS} passed, ${FAIL} failed"
  [[ $FAIL -eq 0 ]] && exit 0 || exit 1
}

main
