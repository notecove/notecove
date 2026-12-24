/**
 * Diagnostic bundle export (gh#111 Phase 5): packages everything needed to diagnose a
 * CONFIRMED (non-transient) verify mismatch into one self-contained .tar.gz, so it can
 * be inspected on a machine with no access to either SD.
 *
 * Shells out to the system `tar` binary to build the .tar.gz -- matches the project's
 * existing convention in `package-release.ts` of shelling out rather than adding an npm
 * tar dependency.
 *
 * Contains, per the gh#111 Phase 5 task body:
 *  - diff-report.json: the mismatched paths (added/removed/changed) plus both sides'
 *    manifest entry for each (null on whichever side doesn't have it).
 *  - local-watermarks.json / remote-watermarks.json: each side's `buildLinkStatusReport`
 *    output at comparison time.
 *  - local-crdt-health.json / remote-crdt-health.json: `notecove-admin crdt-health
 *    --json` output from each side, as supplied by the caller.
 *  - local-file-listing.txt / remote-file-listing.txt: each side's full manifest.
 *  - mismatched-content/{local,remote}/{path}: the actual PHYSICAL bytes of ONLY the
 *    mismatched paths, fetched from whichever side(s) have them -- never a wholesale
 *    copy of the SD. A changed path (present on both sides) yields both copies, so the
 *    two can be diffed directly; an added/removed path yields only the side that has it.
 */

import { execFile } from 'node:child_process';
import { mkdir, writeFile, rm, rename } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { ManifestDiff, SdManifest } from './sd-manifest.js';
import type { SdStatusReport } from './link-status.js';
import { assertSafeSdRelativePath } from './path-safety.js';

const execFileAsync = promisify(execFile);

export interface VerifyBundleInput {
  sdId: string;
  diff: ManifestDiff;
  localManifest: SdManifest;
  remoteManifest: SdManifest;
  localWatermarks: SdStatusReport;
  remoteWatermarks: SdStatusReport;
  /** Raw `notecove-admin crdt-health --json` stdout for this side. */
  localCrdtHealth: string;
  /** Raw `notecove-admin crdt-health --json` stdout for the peer. */
  remoteCrdtHealth: string;
  /** Reads a mismatched path's PHYSICAL bytes from the local SD. Only called for paths `localManifest` lists. */
  readLocalFile: (path: string) => Promise<Uint8Array>;
  /** Fetches a mismatched path's PHYSICAL bytes from the peer (e.g. a diagnostic-request frame). Only called for paths `remoteManifest` lists. */
  readRemoteFile: (path: string) => Promise<Uint8Array>;
  /** Directory the finished .tar.gz is written into. Created if missing. */
  outputDir: string;
  now?: () => Date;
}

export interface VerifyBundleResult {
  /** The finished .tar.gz's absolute path, under `outputDir`. */
  bundlePath: string;
}

function mismatchedPaths(diff: ManifestDiff): string[] {
  return [...new Set([...diff.added, ...diff.removed, ...diff.changed])].sort();
}

function manifestLines(manifest: SdManifest): string {
  const fileLines = manifest.files.map((f) => `${f.path}\t${f.size}${f.hash ? `\t${f.hash}` : ''}`);
  const dirLines = manifest.dirs.map((d) => `${d}/`);
  return [...fileLines, ...dirLines].join('\n') + '\n';
}

function timestampSlug(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export async function writeVerifyBundle(input: VerifyBundleInput): Promise<VerifyBundleResult> {
  const now = (input.now ?? (() => new Date()))();
  await mkdir(input.outputDir, { recursive: true });

  const slug = `${input.sdId}-${timestampSlug(now)}`;
  const stageDir = join(input.outputDir, `.verify-bundle-${slug}`);
  const bundlePath = join(input.outputDir, `verify-bundle-${slug}.tar.gz`);
  await mkdir(stageDir, { recursive: true });

  try {
    const paths = mismatchedPaths(input.diff);
    // The diff's paths ultimately trace back to a peer's manifest (gh#111 code review,
    // Security Critical finding): a `..`-laden or absolute path here would otherwise be
    // joined onto `contentDir` below and could write outside the stage dir entirely.
    for (const path of paths) {
      assertSafeSdRelativePath(path);
    }
    const localByPath = new Map(input.localManifest.files.map((f) => [f.path, f]));
    const remoteByPath = new Map(input.remoteManifest.files.map((f) => [f.path, f]));

    const diffReport = {
      sdId: input.sdId,
      added: input.diff.added,
      removed: input.diff.removed,
      changed: input.diff.changed,
      entries: Object.fromEntries(
        paths.map((path) => [
          path,
          { local: localByPath.get(path) ?? null, remote: remoteByPath.get(path) ?? null },
        ])
      ),
    };

    await writeFile(join(stageDir, 'diff-report.json'), JSON.stringify(diffReport, null, 2));
    await writeFile(
      join(stageDir, 'local-watermarks.json'),
      JSON.stringify(input.localWatermarks, null, 2)
    );
    await writeFile(
      join(stageDir, 'remote-watermarks.json'),
      JSON.stringify(input.remoteWatermarks, null, 2)
    );
    await writeFile(join(stageDir, 'local-crdt-health.json'), input.localCrdtHealth);
    await writeFile(join(stageDir, 'remote-crdt-health.json'), input.remoteCrdtHealth);
    await writeFile(join(stageDir, 'local-file-listing.txt'), manifestLines(input.localManifest));
    await writeFile(join(stageDir, 'remote-file-listing.txt'), manifestLines(input.remoteManifest));

    const contentDir = join(stageDir, 'mismatched-content');
    for (const path of paths) {
      if (localByPath.has(path)) {
        const dest = join(contentDir, 'local', path);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, await input.readLocalFile(path));
      }
      if (remoteByPath.has(path)) {
        const dest = join(contentDir, 'remote', path);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, await input.readRemoteFile(path));
      }
    }

    // Built under a '.tmp' name and renamed into place only once `tar` exits, rather
    // than having `tar` write `bundlePath` directly: `rename` is atomic on the same
    // filesystem (same directory here), so nothing polling `outputDir` for the finished
    // bundle -- this is fire-and-forget from VerifyMonitor's `onConfirmed`, so a caller
    // has no other way to know when it's ready -- can ever observe a `bundlePath`-named
    // file that `tar` is still mid-write on and read a truncated archive.
    const tmpBundlePath = `${bundlePath}.tmp`;
    // Pass the archive by bare name with cwd set to its directory, matching
    // package-release.ts's convention -- avoids GNU tar on Windows reading an absolute
    // 'C:\...' path as a remote 'host:file'.
    await execFileAsync('tar', ['-czf', basename(tmpBundlePath), '-C', stageDir, '.'], {
      cwd: dirname(bundlePath),
    });
    await rename(tmpBundlePath, bundlePath);

    return { bundlePath };
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
}
