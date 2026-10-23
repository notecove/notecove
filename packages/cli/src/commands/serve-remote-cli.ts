/**
 * Local CLI bundle path resolution, shared by `notecove serve --ssh --install-cli`
 * (which embeds the bundle inline in its single combined setup script) and
 * `notecove install-cli` (which hands it to `installCliOnRemote`).
 *
 * Remote detection/install primitives (`findRemoteCli`, `checkRemoteNodeVersion`,
 * `installRemoteCli`, `translateSshOptsForScp`, etc.) live in
 * `../lib/remote-cli-provision.ts`.
 */
import { existsSync } from 'fs';
import path from 'path';

/**
 * Locate the local dist-bundle/cli.cjs file from the running process.
 *
 * Works in two modes:
 * - Production (dist-bundle/notecove entry point): cli.cjs is in the same dir as the entry point
 * - Dev (dist/index.js entry point via tsx): dist-bundle is one level up from the entry dir
 *
 * Uses process.argv[1] (the entry point) to locate the bundle — avoids import.meta.url
 * which is unavailable in Jest's CJS test environment.
 *
 * @param searchDir Override for testing; defaults to the directory of process.argv[1]
 */
export function findLocalBundlePath(searchDir?: string): string {
  const dir = searchDir ?? path.dirname(process.argv[1] ?? '');
  const candidates = [
    path.resolve(dir, 'cli.cjs'),
    path.resolve(dir, '../dist-bundle', 'cli.cjs'),
    path.resolve(dir, '../../dist-bundle', 'cli.cjs'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    `Cannot locate notecove CLI bundle for remote installation.\nSearched:\n${candidates.map((c) => `  - ${c}`).join('\n')}`
  );
}
