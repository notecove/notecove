/**
 * Packages a `headless-release/{version}/{platform}-{arch}/` build output directory
 * (produced by `build-headless-sea.ts` / `headless-sea-linux-build.sh`) into a single
 * `.tar.gz` for shipping to a remote host over `scp`.
 *
 * Shells out to the system `tar` (matches the project's existing convention in
 * `resolve-node-binary.ts` of shelling out rather than adding an npm tar dependency).
 * Entries are written relative to `dir` (via `tar -C dir .`) so the tarball contains no
 * absolute host paths, and `-p` preserves permissions (notably the binaries'
 * executable bit) through the round trip.
 */
import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export async function packageHeadlessRelease(dir: string, outTarball: string): Promise<void> {
  if (!existsSync(dir)) {
    throw new Error(`Release directory does not exist: ${dir}`);
  }

  await execFileAsync('tar', ['-czpf', outTarball, '-C', dir, '.']);
}
