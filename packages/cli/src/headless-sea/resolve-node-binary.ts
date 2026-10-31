/**
 * The SEA binary is produced by copying a real `node` executable and injecting the
 * bundled JS blob into it. Building for the host's own arch just reuses
 * `process.execPath`. Building for a *different* arch (e.g. macOS x64 from an arm64
 * build host) needs an actual `node` binary for that arch, which this host can't run
 * natively — so it's downloaded from nodejs.org and cached.
 *
 * Cross-arch builds are only supported on macOS: Xcode's clang toolchain can target
 * both Apple Silicon and Intel from either host (verified by actually cross-compiling
 * better-sqlite3's native addon and running it under Rosetta), whereas Linux has no
 * equivalent single-host cross-arch path and already uses separate per-arch containers
 * (see scripts/headless-sea-linux-build.sh).
 *
 * Duplicated from packages/desktop/src/main/headless-sea/resolve-node-binary.ts: pure
 * build tooling with no runtime dependents, so a cross-package import would only add
 * coupling between two independently-buildable SEA binaries.
 */
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, rmSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

export function assertCrossArchBuildSupported(
  hostPlatform: string,
  hostArch: string,
  targetArch: string
): void {
  if (targetArch === hostArch) return;
  if (hostPlatform !== 'darwin') {
    throw new Error(
      `Cross-arch SEA builds (host ${hostPlatform}/${hostArch} -> target ${targetArch}) are only ` +
        `supported on macOS. Other platforms must build natively per-arch (see ` +
        `scripts/headless-sea-linux-build.sh for the Linux per-arch-container approach).`
    );
  }
}

/** Resolves (downloading + caching if necessary) a `node` executable for `targetArch`. */
export function resolveNodeBinaryForArch(targetArch: string): string {
  assertCrossArchBuildSupported(process.platform, process.arch, targetArch);
  if (targetArch === process.arch) return process.execPath;

  const cacheDir = join(
    homedir(),
    '.cache',
    'notecove-headless-sea',
    `node-${process.version}-darwin-${targetArch}`
  );
  const binaryPath = join(cacheDir, 'bin', 'node');
  if (existsSync(binaryPath)) return binaryPath;

  rmSync(cacheDir, { recursive: true, force: true });
  mkdirSync(cacheDir, { recursive: true });
  const tarballUrl = `https://nodejs.org/dist/${process.version}/node-${process.version}-darwin-${targetArch}.tar.xz`;
  const tarballPath = join(cacheDir, 'node.tar.xz');
  console.log(`[resolve-node-binary] downloading ${tarballUrl} (cached at ${cacheDir})`);
  execFileSync('curl', ['-fsSL', '-o', tarballPath, tarballUrl], { stdio: 'inherit' });
  execFileSync('tar', ['xf', tarballPath, '-C', cacheDir, '--strip-components=1'], {
    stdio: 'inherit',
  });
  rmSync(tarballPath, { force: true });

  if (!existsSync(binaryPath)) {
    throw new Error(`Expected a node binary at ${binaryPath} after extracting ${tarballUrl}`);
  }
  return binaryPath;
}
