/**
 * Resolves (or builds on demand) a local `headless-release/{version}/{platform}-{arch}/`
 * directory for `notecove install-headless` to ship to a remote.
 *
 * Dispatches to the existing build scripts rather than reimplementing them:
 *   - darwin/arm64 → `pnpm run build:headless-sea` in packages/desktop (native build;
 *     cross-arch from an x64 host works via Xcode's clang, see resolve-node-binary.ts).
 *   - linux/x64, linux/arm64 → scripts/headless-sea-linux-build.sh <arch> (per-arch
 *     podman containers; the only cross-arch path for Linux).
 *   - darwin/x64 is rejected by assertCrossArchBuildSupported (upstream Node SEA bug).
 */
import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

import { assertCrossArchBuildSupported } from '../headless-sea/resolve-node-binary.js';
import type { RemotePlatform } from './detect-remote-platform.js';

export function resolveLocalBuildDir(
  repoRoot: string,
  version: string,
  target: RemotePlatform
): string | null {
  const dir = join(repoRoot, 'headless-release', version, `${target.platform}-${target.arch}`);
  return existsSync(dir) ? dir : null;
}

// Stays async so a synchronous throw below (e.g. the podman-missing check) rejects the
// returned promise instead of throwing synchronously.
// eslint-disable-next-line @typescript-eslint/require-await
export async function buildHeadlessRelease(
  repoRoot: string,
  version: string,
  target: RemotePlatform,
  hostPlatform: string = process.platform,
  hostArch: string = process.arch
): Promise<string> {
  if (target.platform === 'darwin') {
    if (hostPlatform !== 'darwin') {
      throw new Error(
        `Cannot build a macOS headless release from a ${hostPlatform} host. Build it on a Mac, ` +
          'or pass --binary with a pre-built release.'
      );
    }
    assertCrossArchBuildSupported(hostPlatform, hostArch, target.arch);
    execFileSync('pnpm', ['run', 'build:headless-sea', '--', '--target-arch', target.arch], {
      cwd: join(repoRoot, 'packages', 'desktop'),
      stdio: 'inherit',
    });
  } else if (target.platform === 'linux') {
    try {
      execFileSync('podman', ['--version'], { stdio: 'ignore' });
    } catch {
      throw new Error(
        'Building a Linux headless release requires podman (used to cross-build per-arch in ' +
          'containers). Install podman, or pass --binary with a pre-built release.'
      );
    }
    execFileSync('bash', ['scripts/headless-sea-linux-build.sh', target.arch], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
  } else {
    // Unreachable given RemotePlatform's type; cast to satisfy TypeScript (never here).
    throw new Error(
      `Unsupported target platform for headless release build: ${target.platform as string}`
    );
  }

  const builtDir = resolveLocalBuildDir(repoRoot, version, target);
  if (!builtDir) {
    throw new Error(
      `Build appeared to succeed but no release directory was found at ` +
        `headless-release/${version}/${target.platform}-${target.arch}`
    );
  }
  return builtDir;
}
