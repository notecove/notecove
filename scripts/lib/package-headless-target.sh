#!/usr/bin/env bash
#
# package-headless-target.sh — packages one platform/arch's built headless-release
# output directory into a release tarball. Extracted from build-release-headless.sh so
# it can be exercised directly by a Jest test (packages/cli/src/headless-install/
# __tests__/package-headless-target.test.ts) via execFileSync — this repo has no
# bats/shell test framework, so Jest + a real bash subprocess is the available option.
#
# Defines package_target() only; has no top-level execution, so sourcing it is safe
# from both build-release-headless.sh and a test harness.
#
# Expects $TARBALL_DIR and $VERSION to already be set by the caller (as
# build-release-headless.sh does before sourcing this file).
#
# Forces both binaries back to 0755 on the HOST side, immediately before tar -czpf: a
# Linux build produced inside headless-sea-linux-build.sh's podman container, written
# through a macOS virtiofs/9p bind mount, has been observed to lose its mode entirely
# (0600, not just the execute bit) despite build-headless-sea.ts's own
# chmodSync(binaryPath, 0o755) right after injecting the SEA blob (see GH#82, Explore
# note id c4p1vctma0wb2262p37rpnyce1). An absolute `chmod 0755` (not symbolic `+x`)
# lands on the intended mode regardless of whatever the corrupted starting mode was.
# This runs after the container has fully exited, right at the point the tarball is
# sealed, so it's effective regardless of the exact upstream timing/caching mechanism.
package_target() {
  local platform="$1"
  local arch="$2"
  local src_dir="$3"
  local tarball="$TARBALL_DIR/notecove-headless-$VERSION-$platform-$arch.tar.gz"
  echo "=== packaging $platform/$arch -> $tarball ==="
  chmod 0755 "$src_dir"/notecove-headless "$src_dir"/notecove
  # Pass the archive by bare name from inside $TARBALL_DIR: GNU tar on Windows (Git Bash)
  # reads a 'C:\...' archive path as a remote 'host:file' and fails. Resolve $src_dir first
  # since the subshell changes directory.
  local abs_src_dir
  abs_src_dir="$(cd "$src_dir" && pwd)"
  (cd "$TARBALL_DIR" && tar -czpf "$(basename "$tarball")" -C "$abs_src_dir" .)
}
