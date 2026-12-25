#!/usr/bin/env bash
#
# test-upload-headless-release.sh — Integration tests for upload-headless-release.sh,
# covering local-path uploads only (s3/rsync destinations need real credentials/network
# and aren't exercised here). Mirrors the pass/fail harness style of
# test-release-scripts.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PASS_COUNT=0
FAIL_COUNT=0

pass() {
  echo -e "\033[0;32mPASS\033[0m $1"
  PASS_COUNT=$((PASS_COUNT + 1))
}

fail() {
  echo -e "\033[0;31mFAIL\033[0m $1"
  FAIL_COUNT=$((FAIL_COUNT + 1))
}

assert_file_exists() {
  if [[ -f "$1" ]]; then
    pass "$2"
  else
    fail "$2 (file not found: $1)"
  fi
}

assert_file_missing() {
  if [[ ! -f "$1" ]]; then
    pass "$2"
  else
    fail "$2 (file unexpectedly exists: $1)"
  fi
}

# ─── shared sandbox setup ──────────────────────────────────────────────────

setup_sandbox() {
  local tmp_root
  tmp_root="$(mktemp -d)"

  node -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const ed = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync('$tmp_root/ed25519-key.pem', ed.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const edPub = ed.publicKey.export({ type: 'spki', format: 'der' }).subarray(12);
    fs.writeFileSync('$tmp_root/ed25519-pub.hex', edPub.toString('hex'));
    const ml = crypto.generateKeyPairSync('ml-dsa-65');
    fs.writeFileSync('$tmp_root/mldsa-key.pem', ml.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const mlPub = ml.publicKey.export({ type: 'spki', format: 'der' });
    fs.writeFileSync('$tmp_root/mldsa-pub.hex', mlPub.toString('hex'));
  "

  mkdir -p "$tmp_root/headless-release/9.9.9/tarballs"
  echo "dummy tarball content" > "$tmp_root/headless-release/9.9.9/tarballs/notecove-headless-9.9.9-darwin-arm64.tar.gz"

  echo "$tmp_root"
}

verify_signature() {
  local manifest="$1" sig_file="$2" pub_hex_file="$3" key_type="$4"
  node -e "
    const fs = require('fs');
    const crypto = require('crypto');
    const manifest = fs.readFileSync('$manifest');
    const sig = Buffer.from(fs.readFileSync('$sig_file', 'utf-8').trim(), 'base64');
    const pubHex = fs.readFileSync('$pub_hex_file', 'utf-8').trim();
    let publicKey;
    if ('$key_type' === 'ed25519') {
      const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
      publicKey = crypto.createPublicKey({
        key: Buffer.concat([spkiPrefix, Buffer.from(pubHex, 'hex')]),
        format: 'der',
        type: 'spki',
      });
    } else {
      publicKey = crypto.createPublicKey({ key: Buffer.from(pubHex, 'hex'), format: 'der', type: 'spki' });
    }
    process.exit(crypto.verify(null, manifest, publicKey, sig) ? 0 : 1);
  "
}

# ─── test suite: ed25519-only mode (no ML_DSA_SIGNING_KEY_FILE) ────────────

test_upload_headless_ed25519_only() {
  echo ""
  echo "=== upload-headless-release.sh: ed25519-only mode (no ML-DSA key configured) ==="

  local tmp_root
  tmp_root="$(setup_sandbox)"
  trap "rm -rf '$tmp_root'" RETURN

  local dest="$tmp_root/server/"
  REPO_ROOT_OVERRIDE="$tmp_root" RELEASE_SIGNING_KEY_FILE="$tmp_root/ed25519-key.pem" \
    bash "$SCRIPT_DIR/upload-headless-release.sh" 9.9.9 "$dest" > "$tmp_root/output.log" 2>&1

  assert_file_exists "$dest/headless-latest.json" "manifest uploaded"
  assert_file_exists "$dest/headless-latest.json.sig" "ed25519 signature uploaded"
  assert_file_missing "$dest/headless-latest.json.sig.mldsa65" "no ml-dsa sidecar when ML_DSA_SIGNING_KEY_FILE is unset"

  if verify_signature "$dest/headless-latest.json" "$dest/headless-latest.json.sig" "$tmp_root/ed25519-pub.hex" "ed25519"; then
    pass "ed25519 signature verifies against the manifest"
  else
    fail "ed25519 signature verifies against the manifest"
  fi
}

# ─── test suite: hybrid mode (ML_DSA_SIGNING_KEY_FILE set) ─────────────────

test_upload_headless_hybrid() {
  echo ""
  echo "=== upload-headless-release.sh: hybrid mode (ML_DSA_SIGNING_KEY_FILE set) ==="

  local tmp_root
  tmp_root="$(setup_sandbox)"
  trap "rm -rf '$tmp_root'" RETURN

  local dest="$tmp_root/server/"
  REPO_ROOT_OVERRIDE="$tmp_root" RELEASE_SIGNING_KEY_FILE="$tmp_root/ed25519-key.pem" \
    ML_DSA_SIGNING_KEY_FILE="$tmp_root/mldsa-key.pem" \
    bash "$SCRIPT_DIR/upload-headless-release.sh" 9.9.9 "$dest" > "$tmp_root/output.log" 2>&1

  assert_file_exists "$dest/headless-latest.json.sig" "ed25519 signature uploaded"
  assert_file_exists "$dest/headless-latest.json.sig.mldsa65" "ml-dsa sidecar signature uploaded when ML_DSA_SIGNING_KEY_FILE is set"

  if verify_signature "$dest/headless-latest.json" "$dest/headless-latest.json.sig.mldsa65" "$tmp_root/mldsa-pub.hex" "ml-dsa"; then
    pass "ml-dsa sidecar signature verifies against the manifest"
  else
    fail "ml-dsa sidecar signature verifies against the manifest"
  fi
}

# ─── run all tests ─────────────────────────────────────────────────────────

main() {
  echo "Running upload-headless-release.sh integration tests..."

  test_upload_headless_ed25519_only
  test_upload_headless_hybrid

  echo ""
  echo "Results: $PASS_COUNT passed, $FAIL_COUNT failed"
  [[ $FAIL_COUNT -eq 0 ]]
}

main
