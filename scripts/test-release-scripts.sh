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
  SKIP_HOMEBREW_CASK_UPDATE=1 \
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
     SKIP_HOMEBREW_CASK_UPDATE=1 \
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

# ─── test suite: sign-release-manifest.cjs dual (ed25519 + ml-dsa) signing ─

test_sign_release_manifest() {
  echo ""
  echo "=== sign-release-manifest.cjs dual signing ==="

  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  local manifest="$tmp_root/manifest.json"
  echo '{"version":"9.9.9"}' > "$manifest"

  local ed25519_key="$tmp_root/ed25519-private.pem"
  local mldsa_key="$tmp_root/mldsa-private.pem"

  node -e "
    const crypto = require('crypto');
    const fs = require('fs');
    const { privateKey: edKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync('$ed25519_key', edKey.export({ format: 'pem', type: 'pkcs8' }));
    const { privateKey: mlKey } = crypto.generateKeyPairSync('ml-dsa-65');
    fs.writeFileSync('$mldsa_key', mlKey.export({ format: 'pem', type: 'pkcs8' }));
  "

  # Single-key invocation must stay byte-identical to the pre-existing (ed25519-only) behavior.
  local single_out
  single_out="$(node "$REPO_ROOT/scripts/sign-release-manifest.cjs" "$manifest" "$ed25519_key")"
  local single_line_count
  single_line_count="$(printf '%s' "$single_out" | wc -l | tr -d ' ')"
  if [[ "$single_line_count" == "0" ]]; then
    pass "single-key invocation: emits exactly one line (no ml-dsa line)"
  else
    fail "single-key invocation: emits exactly one line (got $single_line_count newlines)"
  fi

  if node -e "
    const crypto = require('crypto');
    const fs = require('fs');
    const sig = Buffer.from('$single_out', 'base64');
    const manifestBytes = fs.readFileSync('$manifest');
    const privateKey = crypto.createPrivateKey(fs.readFileSync('$ed25519_key'));
    const publicKey = crypto.createPublicKey(privateKey);
    process.exit(crypto.verify(null, manifestBytes, publicKey, sig) ? 0 : 1);
  "; then
    pass "single-key invocation: ed25519 signature verifies"
  else
    fail "single-key invocation: ed25519 signature verifies"
  fi

  # Dual-key invocation: a second stdout line carries the ml-dsa signature.
  local dual_out ed_line mldsa_line
  dual_out="$(node "$REPO_ROOT/scripts/sign-release-manifest.cjs" "$manifest" "$ed25519_key" "$mldsa_key")"
  ed_line="$(printf '%s' "$dual_out" | sed -n '1p')"
  mldsa_line="$(printf '%s' "$dual_out" | sed -n '2p')"

  if [[ -n "$mldsa_line" ]]; then
    pass "dual-key invocation: emits a second (ml-dsa) line"
  else
    fail "dual-key invocation: emits a second (ml-dsa) line"
  fi

  if [[ "$ed_line" == "$single_out" ]]; then
    pass "dual-key invocation: first line's ed25519 signature matches single-key output"
  else
    fail "dual-key invocation: first line's ed25519 signature matches single-key output"
  fi

  if node -e "
    const crypto = require('crypto');
    const fs = require('fs');
    const sig = Buffer.from('$mldsa_line', 'base64');
    const manifestBytes = fs.readFileSync('$manifest');
    const privateKey = crypto.createPrivateKey(fs.readFileSync('$mldsa_key'));
    const publicKey = crypto.createPublicKey(privateKey);
    process.exit(crypto.verify(null, manifestBytes, publicKey, sig) ? 0 : 1);
  "; then
    pass "dual-key invocation: ml-dsa signature verifies"
  else
    fail "dual-key invocation: ml-dsa signature verifies"
  fi
}

# ─── test suite: verify-release-manifest.cjs independent PASS/FAIL/SKIP report ──

test_verify_release_manifest() {
  echo ""
  echo "=== verify-release-manifest.cjs independent signature verification ==="

  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" RETURN

  # A fake release-signing.ts-shaped source, standing in for the real one via
  # RELEASE_SIGNING_SOURCE_OVERRIDE, so this test can supply its own keypair rather than
  # needing the real (outside-the-repo) production private key.
  node -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const ed = crypto.generateKeyPairSync('ed25519');
    const edPrivPem = ed.privateKey.export({ type: 'pkcs8', format: 'pem' });
    fs.writeFileSync('$tmp_root/ed25519-key.pem', edPrivPem);
    const edPubHex = ed.publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('hex');

    const ml = crypto.generateKeyPairSync('ml-dsa-65');
    fs.writeFileSync('$tmp_root/mldsa-key.pem', ml.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const mlPubHex = ml.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');

    fs.writeFileSync('$tmp_root/release-signing-both.ts',
      \"const RELEASE_SIGNING_PUBLIC_KEY_HEX =\\n  '\" + edPubHex + \"';\\n\" +
      \"const ML_DSA_SIGNING_PUBLIC_KEY_HEX = '\" + mlPubHex + \"';\\n\");
    fs.writeFileSync('$tmp_root/release-signing-no-mldsa.ts',
      \"const RELEASE_SIGNING_PUBLIC_KEY_HEX =\\n  '\" + edPubHex + \"';\\n\" +
      \"const ML_DSA_SIGNING_PUBLIC_KEY_HEX = '';\\n\");
  "

  echo '{"version":"9.9.9"}' > "$tmp_root/manifest.json"
  node "$REPO_ROOT/scripts/sign-release-manifest.cjs" "$tmp_root/manifest.json" "$tmp_root/ed25519-key.pem" "$tmp_root/mldsa-key.pem" \
    > "$tmp_root/sign-output.tmp"
  head -n1 "$tmp_root/sign-output.tmp" > "$tmp_root/manifest.json.sig"
  tail -n+2 "$tmp_root/sign-output.tmp" > "$tmp_root/manifest.json.sig.mldsa65"
  echo -n "not-a-valid-signature-at-all" | base64 > "$tmp_root/manifest.json.sig.bad"

  # valid ed25519-only
  if RELEASE_SIGNING_SOURCE_OVERRIDE="$tmp_root/release-signing-no-mldsa.ts" \
    node "$REPO_ROOT/scripts/verify-release-manifest.cjs" "$tmp_root/manifest.json" "$tmp_root/manifest.json.sig" \
    > "$tmp_root/out1.log" 2>&1; then
    if grep -q "Ed25519: PASS" "$tmp_root/out1.log"; then
      pass "reports PASS and exits 0 for a correctly-signed manifest"
    else
      fail "reports PASS and exits 0 for a correctly-signed manifest (missing PASS line)"
    fi
  else
    fail "reports PASS and exits 0 for a correctly-signed manifest (nonzero exit)"
  fi

  # tampered signature
  if RELEASE_SIGNING_SOURCE_OVERRIDE="$tmp_root/release-signing-no-mldsa.ts" \
    node "$REPO_ROOT/scripts/verify-release-manifest.cjs" "$tmp_root/manifest.json" "$tmp_root/manifest.json.sig.bad" \
    > "$tmp_root/out2.log" 2>&1; then
    fail "reports FAIL and exits non-zero for a bad signature (exited 0)"
  else
    if grep -q "Ed25519: FAIL" "$tmp_root/out2.log"; then
      pass "reports FAIL and exits non-zero for a bad signature"
    else
      fail "reports FAIL and exits non-zero for a bad signature (missing FAIL line)"
    fi
  fi

  # valid ed25519 + valid ml-dsa, both configured
  if RELEASE_SIGNING_SOURCE_OVERRIDE="$tmp_root/release-signing-both.ts" \
    node "$REPO_ROOT/scripts/verify-release-manifest.cjs" "$tmp_root/manifest.json" "$tmp_root/manifest.json.sig" "$tmp_root/manifest.json.sig.mldsa65" \
    > "$tmp_root/out3.log" 2>&1; then
    if grep -q "Ed25519: PASS" "$tmp_root/out3.log" && grep -q "ML-DSA: PASS" "$tmp_root/out3.log"; then
      pass "reports PASS for both ed25519 and ml-dsa when both are valid"
    else
      fail "reports PASS for both ed25519 and ml-dsa when both are valid (missing a PASS line)"
    fi
  else
    fail "reports PASS for both ed25519 and ml-dsa when both are valid (nonzero exit)"
  fi

  # ml-dsa sidecar given, but no production key configured (today's real repo state)
  if RELEASE_SIGNING_SOURCE_OVERRIDE="$tmp_root/release-signing-no-mldsa.ts" \
    node "$REPO_ROOT/scripts/verify-release-manifest.cjs" "$tmp_root/manifest.json" "$tmp_root/manifest.json.sig" "$tmp_root/manifest.json.sig.mldsa65" \
    > "$tmp_root/out4.log" 2>&1; then
    if grep -q "ML-DSA: SKIP" "$tmp_root/out4.log"; then
      pass "reports SKIP for ml-dsa (not FAIL) when no production ml-dsa key is configured yet"
    else
      fail "reports SKIP for ml-dsa (not FAIL) when no production ml-dsa key is configured yet (missing SKIP line)"
    fi
  else
    fail "reports SKIP for ml-dsa (not FAIL) when no production ml-dsa key is configured yet (nonzero exit)"
  fi

  # missing args
  if node "$REPO_ROOT/scripts/verify-release-manifest.cjs" > "$tmp_root/out5.log" 2>&1; then
    fail "exits non-zero and prints usage when called with no arguments"
  else
    if grep -qi "usage" "$tmp_root/out5.log"; then
      pass "exits non-zero and prints usage when called with no arguments"
    else
      fail "exits non-zero and prints usage when called with no arguments (missing usage message)"
    fi
  fi
}

# ─── test suite: generate-release-signing-key.cjs dual keypair generation ──

test_generate_release_signing_key() {
  echo ""
  echo "=== generate-release-signing-key.cjs dual keypair generation ==="

  local tmp_root
  tmp_root="$(mktemp -d)"
  trap "rm -rf '$tmp_root'" EXIT

  local out_file="$tmp_root/output.txt"
  node "$REPO_ROOT/scripts/generate-release-signing-key.cjs" > "$out_file"

  if node -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const text = fs.readFileSync('$out_file', 'utf-8');

    const edSection = text.split('=== ML-DSA-65 ===')[0];
    const mlSection = text.split('=== ML-DSA-65 ===')[1];
    if (!edSection || !mlSection) { console.error('missing === ML-DSA-65 === section marker'); process.exit(1); }

    const edHexMatch = edSection.match(/Public key \(hex\)[^\n]*\n([0-9a-f]+)/);
    const edPemMatch = edSection.match(/(-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----)/);
    const mlHexMatch = mlSection.match(/Public key \(hex\)[^\n]*\n([0-9a-f]+)/);
    const mlPemMatch = mlSection.match(/(-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----)/);
    if (!edHexMatch || !edPemMatch || !mlHexMatch || !mlPemMatch) {
      console.error('missing a public-key-hex or private-key-PEM block');
      process.exit(1);
    }

    // ed25519's printed hex is the raw 32-byte key, matching release-signing.ts's
    // publicKeyFromHex convention (strips the 12-byte SPKI DER prefix).
    const edPub = edHexMatch[1];
    if (Buffer.from(edPub, 'hex').length !== 32) {
      console.error('ed25519 public key hex is not 32 raw bytes');
      process.exit(1);
    }
    const edPrivateKey = crypto.createPrivateKey(edPemMatch[1]);
    const edDerivedPublic = crypto
      .createPublicKey(edPrivateKey)
      .export({ type: 'spki', format: 'der' })
      .subarray(12)
      .toString('hex');
    if (edDerivedPublic !== edPub) {
      console.error('printed ed25519 public key does not match the printed private key');
      process.exit(1);
    }

    // ml-dsa's printed hex is the full SPKI DER, matching release-signing.ts's
    // mlDsaPublicKeyFromHex convention (no prefix-stripping, unlike ed25519).
    const mlPub = mlHexMatch[1];
    const mlPrivateKey = crypto.createPrivateKey(mlPemMatch[1]);
    const mlDerivedPublic = crypto
      .createPublicKey(mlPrivateKey)
      .export({ type: 'spki', format: 'der' })
      .toString('hex');
    if (mlDerivedPublic !== mlPub) {
      console.error('printed ml-dsa public key does not match the printed private key');
      process.exit(1);
    }

    const message = Buffer.from('test message');
    const edSig = crypto.sign(null, message, edPrivateKey);
    if (!crypto.verify(null, message, crypto.createPublicKey(edPrivateKey), edSig)) {
      console.error('ed25519 keypair does not sign/verify');
      process.exit(1);
    }
    const mlSig = crypto.sign(null, message, mlPrivateKey);
    if (!crypto.verify(null, message, crypto.createPublicKey(mlPrivateKey), mlSig)) {
      console.error('ml-dsa keypair does not sign/verify');
      process.exit(1);
    }
  "; then
    pass "prints a valid ed25519 keypair and a valid ml-dsa-65 keypair, each usable to sign/verify"
  else
    fail "prints a valid ed25519 keypair and a valid ml-dsa-65 keypair, each usable to sign/verify"
  fi
}

# ─── run all tests ─────────────────────────────────────────────────────────

main() {
  echo "Running release script integration tests..."

  test_upload_backup
  test_upload_backup_first_upload
  test_rollback_happy_path
  test_rollback_missing_version_dir
  test_rollback_missing_manifest_files
  test_sign_release_manifest
  test_verify_release_manifest
  test_generate_release_signing_key

  echo ""
  echo "Results: ${PASS} passed, ${FAIL} failed"
  [[ $FAIL -eq 0 ]] && exit 0 || exit 1
}

main
