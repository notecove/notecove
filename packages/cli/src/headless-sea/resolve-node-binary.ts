/**
 * The SEA binary is produced by copying a real `node` executable and injecting the
 * bundled JS blob into it. Building for the host's own arch just reuses
 * `process.execPath`. Building for a *different* arch needs an actual `node` binary
 * for that arch, which this host can't run natively — so it's downloaded from
 * nodejs.org and cached.
 *
 * Cross-arch builds are only supported on macOS, targeting arm64: Xcode's clang
 * toolchain can cross-compile native addons for Apple Silicon from an x64 host
 * (verified by actually cross-compiling better-sqlite3's native addon), whereas Linux
 * has no equivalent single-host cross-arch path and already uses separate per-arch
 * containers (see scripts/headless-sea-linux-build.sh).
 *
 * macOS x64 is rejected as a target unconditionally, cross-arch or native. Node.js SEA
 * binaries (node --build-sea + postject's Mach-O blob injection) crash on startup on
 * macOS x86_64 — confirmed on real Intel hardware with a minimal `node --build-sea`
 * repro involving no cross-compilation at all (nodejs/node#62893). This is an upstream,
 * deliberately-unfixed bug: Node core skipped the SEA tests on x64 macOS rather than
 * chase it, since "x64 macOS is being phased out" (nodejs/node#60250, nodejs/node#59553).
 * pnpm and Bitwarden both hit the same wall and dropped their macOS x64 SEA/CLI
 * artifacts for the same reason.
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
  if (hostPlatform === 'darwin' && targetArch === 'x64') {
    throw new Error(
      'macOS x64 SEA builds are not supported: Node.js SEA binaries crash on startup on macOS ' +
        'x86_64 due to an upstream, deliberately-unfixed Node.js bug. This reproduces even when ' +
        'building and running natively on real Intel hardware, with no cross-compilation ' +
        'involved — see https://github.com/nodejs/node/issues/62893 and ' +
        'https://github.com/nodejs/node/pull/60250. Headless macOS builds only target arm64 ' +
        '(Apple Silicon).'
    );
  }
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
