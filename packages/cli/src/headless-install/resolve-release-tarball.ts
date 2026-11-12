/**
 * Resolves the local `.tar.gz` release artifact to ship to a remote host — shared by
 * `install-headless` (the daemon+CLI combined release) and `install-cli`/`serve
 * --install-cli` (the same release, used only for its `notecove` CLI binary).
 *
 * Extracted from `orchestrate.ts` with no behavior change, so both consumers walk the
 * exact same resolution order: `--binary` override → local `headless-release/` cache
 * (only possible with a `repoRoot`) → download a published release from notecove.io
 * (works with or without a `repoRoot`) → build on demand (only possible with a
 * `repoRoot`, and only as a last resort, since it needs podman/Xcode).
 */
import { tmpdir } from 'os';
import { join } from 'path';

import { buildHeadlessRelease, resolveLocalBuildDir } from './build-release.js';
import type { RemotePlatform } from './detect-remote-platform.js';
import { defaultHeadlessCacheDir, downloadHeadlessRelease } from './download-release.js';
import { packageHeadlessRelease } from './package-release.js';
import { platformArchKey } from './platform-arch.js';

export function isTarballPath(path: string): boolean {
  return path.endsWith('.tar.gz') || path.endsWith('.tgz');
}

export interface ResolveTarballPathOptions {
  binaryPath: string | undefined;
  repoRoot: string | null;
  version: string;
  target: RemotePlatform;
}

/** One entry in the release-dir resolution order `resolveTarballPath` walks below. */
type ReleaseDirResolver = () => Promise<string | null>;

/**
 * Resolves the local `.tar.gz` to ship.
 *
 * With `binaryPath`, ships a pre-built tarball as-is, or packages a pre-built release
 * dir as-is — either way skipping every other resolution step. Otherwise, walks
 * `releaseDirResolvers` in order — local `headless-release/` cache (if `repoRoot`) →
 * download from notecove.io → build on demand (if `repoRoot`) — and packages whichever
 * release dir the first non-null resolver returns.
 */
export async function resolveTarballPath(options: ResolveTarballPathOptions): Promise<string> {
  const { binaryPath, repoRoot, version, target } = options;

  if (binaryPath && isTarballPath(binaryPath)) {
    return binaryPath;
  }

  const defaultTarballPath = join(
    tmpdir(),
    `notecove-headless-${version}-${platformArchKey(target)}.tar.gz`
  );

  if (binaryPath) {
    await packageHeadlessRelease(binaryPath, defaultTarballPath);
    return defaultTarballPath;
  }

  const releaseDirResolvers: ReleaseDirResolver[] = [
    () => Promise.resolve(repoRoot ? resolveLocalBuildDir(repoRoot, version, target) : null),
    () => downloadHeadlessRelease(defaultHeadlessCacheDir(), version, target),
    () => (repoRoot ? buildHeadlessRelease(repoRoot, version, target) : Promise.resolve(null)),
  ];

  let releaseDir: string | null = null;
  for (const resolve of releaseDirResolvers) {
    releaseDir = await resolve();
    if (releaseDir) break;
  }

  if (!releaseDir) {
    // Only reachable with no repoRoot: resolveLocalBuildDir/buildHeadlessRelease are
    // skipped entirely, and buildHeadlessRelease itself always throws rather than
    // returning null on failure, so a repoRoot-present call never falls through here.
    throw new Error(
      `No headless release for ${target.platform}/${target.arch} at version ${version} is ` +
        `available for download, and no repo checkout was found to build one on demand. ` +
        `Pass --binary with a pre-built release directory or .tar.gz.`
    );
  }

  await packageHeadlessRelease(releaseDir, defaultTarballPath);
  return defaultTarballPath;
}
