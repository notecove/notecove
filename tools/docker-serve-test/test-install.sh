#!/usr/bin/env bash
# Integration test for `notecove serve --ssh --install-cli`
#
# Tests that the CLI can detect a missing notecove on a remote and install it,
# and that it can detect an outdated version and upgrade it.
#
# Prerequisites:
#   - Docker running
#   - SSH key pair for test (generated here if absent)
#   - packages/cli/dist-bundle/ must be built (`pnpm --filter @notecove/cli build:bundle`)
#
# Usage:
#   ./tools/docker-serve-test/test-install.sh
#
# Exit codes:
#   0  all tests passed
#   1  a test failed
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
BUNDLE_DIR="$REPO_ROOT/packages/cli/dist-bundle"

SSH_KEY="$SCRIPT_DIR/test_key"
SSH_PORT=2244
CONTAINER_NAME="notecove-install-test-$$"

# ─── Cleanup ──────────────────────────────────────────────────────────────────

cleanup() {
  docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
  rm -f "$SSH_KEY" "$SSH_KEY.pub" 2>/dev/null || true
}
trap cleanup EXIT

# ─── Setup ────────────────────────────────────────────────────────────────────

echo "=== notecove serve --install-cli integration test ==="

# Check bundle exists
if [[ ! -f "$BUNDLE_DIR/cli.cjs" ]]; then
  echo "ERROR: dist-bundle/cli.cjs not found. Run: pnpm --filter @notecove/cli build:bundle"
  exit 1
fi

# Generate temporary SSH key pair
ssh-keygen -t ed25519 -f "$SSH_KEY" -N "" -q
SSH_PUBKEY="$(cat "$SSH_KEY.pub")"

# Build Docker image with the test SSH key
echo "Building Docker image..."
docker build \
  --build-arg "SSH_PUBKEY=$SSH_PUBKEY" \
  -t notecove-install-test \
  "$SCRIPT_DIR" \
  --quiet

# ─── Test helpers ─────────────────────────────────────────────────────────────

SSH_OPTS="-p $SSH_PORT -i $SSH_KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10"

remote() {
  ssh $SSH_OPTS testuser@localhost "$@" 2>/dev/null
}

run_notecove() {
  # Run the CLI with --install-cli bypassing the actual tunnel setup.
  # We only test the install detection, not the full SSH tunnel.
  "$BUNDLE_DIR/notecove" serve --ssh "testuser@localhost" \
    --ssh-opts "-p $SSH_PORT -i $SSH_KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null" \
    --install-cli 2>&1 || true
}

pass() { echo "  ✓ $1"; }
fail() { echo "  ✗ $1"; exit 1; }

# ─── Test 1: Fresh install ────────────────────────────────────────────────────

echo ""
echo "--- Test 1: Fresh install (no notecove on remote) ---"

docker run -d --name "$CONTAINER_NAME" -p "$SSH_PORT:22" notecove-install-test
sleep 1  # wait for sshd to start

# Verify notecove is not present initially
if remote "which notecove 2>/dev/null && echo FOUND || echo MISSING" | grep -q "MISSING"; then
  pass "notecove not pre-installed"
else
  fail "expected notecove to be absent before test"
fi

output=$(run_notecove)

# Verify installation
if remote "test -f ~/.local/lib/notecove/cli.cjs && echo OK" | grep -q "OK"; then
  pass "cli.cjs installed to ~/.local/lib/notecove/"
else
  fail "cli.cjs not found at ~/.local/lib/notecove/cli.cjs"
fi

if remote "test -f ~/.local/lib/notecove/notecove && echo OK" | grep -q "OK"; then
  pass "notecove wrapper installed to ~/.local/lib/notecove/"
else
  fail "wrapper not found at ~/.local/lib/notecove/notecove"
fi

if remote "test -L ~/.local/bin/notecove && echo OK" | grep -q "OK"; then
  pass "symlink created at ~/.local/bin/notecove"
else
  fail "symlink not found at ~/.local/bin/notecove"
fi

if remote "~/.local/lib/notecove/notecove --version 2>/dev/null && echo OK" | grep -q "OK"; then
  pass "notecove runs successfully on remote"
else
  fail "notecove --version failed on remote"
fi

if echo "$output" | grep -q "installed successfully"; then
  pass "install success message printed"
else
  fail "expected 'installed successfully' in output. Got: $output"
fi

# ─── Test 2: Already up-to-date ───────────────────────────────────────────────

echo ""
echo "--- Test 2: Already installed and up-to-date ---"

output=$(run_notecove)

if echo "$output" | grep -q "up to date"; then
  pass "up-to-date message printed when version matches"
else
  fail "expected 'up to date' in output. Got: $output"
fi

# ─── Test 3: Upgrade (older version installed) ────────────────────────────────

echo ""
echo "--- Test 3: Upgrade (old dummy version pre-installed) ---"

# Install a dummy 'notecove' with a fake old version
remote "mkdir -p ~/.local/lib/notecove && cat > ~/.local/lib/notecove/notecove << 'EOF'
#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('0.1.0'); process.exit(0); }
EOF
chmod +x ~/.local/lib/notecove/notecove"

output=$(run_notecove)

if echo "$output" | grep -qi "upgrad\|install"; then
  pass "upgrade triggered for outdated version"
else
  fail "expected upgrade message. Got: $output"
fi

# Verify the real CLI is now installed
if remote "~/.local/lib/notecove/notecove --version 2>/dev/null" | grep -qv "0\.1\.0"; then
  pass "CLI upgraded from 0.1.0 to current version"
else
  fail "CLI version still shows 0.1.0 after upgrade"
fi

# ─── Done ─────────────────────────────────────────────────────────────────────

echo ""
echo "=== All integration tests passed ==="
