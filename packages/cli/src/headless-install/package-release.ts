/**
 * Packages a `headless-release/{version}/{platform}-{arch}/` build output directory
 * (produced by `build-headless-sea.ts` / `headless-sea-linux-build.sh`) into a single
 * `.tar.gz` for shipping to a remote host over `scp`.
 *
 * Shells out to the system `tar` (matches the project's existing convention in
 * `resolve-node-binary.ts` of shelling out rather than adding an npm tar dependency).
 * Entries are written relative to `dir` (via `tar -C dir .`) so the tarball contains no
 * absolute host paths, and `-p` preserves permissions through the round trip.
 *
 * Forces both binaries to 0o755 immediately before packaging: `dir` can come from
 * `buildHeadlessRelease()`'s Linux build, which runs inside a podman container writing
 * through a macOS virtiofs/9p bind mount — observed to lose the mode entirely (0600,
 * not just the execute bit) despite `build-headless-sea.ts`'s own
 * `chmodSync(binaryPath, 0o755)` right after injecting the SEA blob (GH#82). This is
 * the TS-side counterpart of the equivalent defensive chmod in
 * `scripts/lib/package-headless-target.sh`, which this function's bash-script sibling
 * fixes for the manual release-cutting path — this one covers the `--binary <dir>`
 * escape hatch and the build-on-demand fallback, neither of which goes through that
 * script. Only the two known binary filenames are touched (not `node_modules/` etc.),
 * and it's silently skipped for a filename not present in `dir` (`resolveTarballPath`
 * also calls this with a CLI-only `--binary <dir>` containing just `notecove`).
 */
import { execFile } from 'child_process';
import { chmodSync, existsSync } from 'fs';
import { basename, dirname, join } from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export async function packageHeadlessRelease(dir: string, outTarball: string): Promise<void> {
  if (!existsSync(dir)) {
    throw new Error(`Release directory does not exist: ${dir}`);
  }

  for (const binaryName of ['notecove-headless', 'notecove']) {
    const binaryPath = join(dir, binaryName);
    if (existsSync(binaryPath)) {
      chmodSync(binaryPath, 0o755);
    }
  }

  // Pass the archive by bare name with cwd set to its directory: GNU tar (e.g. Git for Windows)
  // reads a 'C:\...' archive path as a remote 'host:file' and fails. -C paths aren't affected.
  await execFileAsync('tar', ['-czpf', basename(outTarball), '-C', dir, '.'], {
    cwd: dirname(outTarball),
  });
}
