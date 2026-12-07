/**
 * SD manifest build/diff for the verify-request/verify-response protocol (gh#111 Phase
 * 3): an out-of-band way to answer "what does this side's SD actually contain?"
 * independent of whatever offset/watermark state a sync connection has accumulated, so a
 * stuck or silently-incomplete sync can be diagnosed directly.
 */

import { createHash } from 'node:crypto';
import type { FileSystemAdapter } from '@notecove/shared';
import type { ManifestEntry } from './sync-protocol.js';
import { readPhysicalFile } from './sd-direct-access.js';
import { collectAllSdPaths } from './sd-scan.js';

export interface SdManifest {
  /** Sorted by path. */
  files: ManifestEntry[];
  /** Sorted, SD-relative paths of empty leaf directories. */
  dirs: string[];
}

export interface BuildSdManifestOptions {
  /** Include a sha256 content hash per file. Opt-in: reads and hashes every file's bytes,
   *  which is expensive on a large SD. Named just `hash` here (vs. the CLI's
   *  `--verify-hash`/`verifyHash`, or the wire protocol's `VerifyRequestHeader.includeHashes`
   *  gh#111 code review: naming) deliberately -- this option is local to building one
   *  manifest, not "verification" as a whole, and the wire field name can't be renamed
   *  without breaking handshake compatibility with an already-deployed peer. */
  hash?: boolean;
}

const MACOS_NOISE_NAMES = new Set([
  '.DS_Store',
  'Icon\r',
  '.Spotlight-V100',
  '.fseventsd',
  '.TemporaryItems',
  '.Trashes',
]);

function isMacosNoise(relativePath: string): boolean {
  const name = relativePath.slice(relativePath.lastIndexOf('/') + 1);
  return MACOS_NOISE_NAMES.has(name) || name.startsWith('._');
}

/**
 * Builds a manifest of every file and empty leaf directory under the SD at `root`,
 * reusing `sd-scan.ts`'s walk so this discovers exactly the same paths
 * `assembleOutboundBatch` would offer to sync. Always reads bytes through
 * `readPhysicalFile` (never direct `fs.readFile`) so handing this an
 * `EncryptingFileSystemAdapter` fails loudly via `PhysicalAccessViolationError`, per the
 * ADR's physical/logical access-path split.
 */
export async function buildSdManifest(
  fs: FileSystemAdapter,
  root: string,
  options: BuildSdManifestOptions = {}
): Promise<SdManifest> {
  const { files: paths, emptyDirs, fileStats } = await collectAllSdPaths(fs, root);

  const files: ManifestEntry[] = [];
  for (const path of paths) {
    if (isMacosNoise(path)) continue;
    const full = fs.joinPath(root, path);
    let size: number;
    if (options.hash) {
      // Re-stat right before hashing rather than trusting the walk's cached stat (gh#111
      // code review: concurrency -- the walk can finish long before this path's turn in
      // the hash loop, and under concurrent writes -- the normal operating condition for
      // `--verify-hash` -- that cached size can describe an older version of the file
      // than the bytes we're about to hash).
      try {
        size = (await fs.stat(full)).size;
      } catch {
        continue; // e.g. a root marker file (SD_ID/SD-TYPE/SD_VERSION) that doesn't exist yet.
      }
    } else {
      const cached = fileStats.get(path);
      if (cached) {
        // Already stat'd once by the walk itself (gh#111 code review: performance -- avoid
        // re-stating every path a second time just for `.size`).
        size = cached.size;
      } else {
        try {
          size = (await fs.stat(full)).size;
        } catch {
          continue; // e.g. a root marker file (SD_ID/SD-TYPE/SD_VERSION) that doesn't exist yet.
        }
      }
    }
    const entry: ManifestEntry = { path, size };
    if (options.hash) {
      const data = await readPhysicalFile(fs, full);
      entry.hash = createHash('sha256').update(data).digest('hex');
    }
    files.push(entry);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const dirs = [...emptyDirs].sort();

  return { files, dirs };
}

export interface ManifestDiff {
  /** Paths present in `b` but not `a` -- files and empty leaf dirs together. */
  added: string[];
  /** Paths present in `a` but not `b`. */
  removed: string[];
  /** File paths present in both, whose size or hash differs. */
  changed: string[];
}

/** Compares two manifests' file sets (by size, and by hash when both sides have one) and empty-leaf-directory sets. */
export function diffSdManifests(a: SdManifest, b: SdManifest): ManifestDiff {
  const aFiles = new Map(a.files.map((f) => [f.path, f]));
  const bFiles = new Map(b.files.map((f) => [f.path, f]));

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [path, bEntry] of bFiles) {
    const aEntry = aFiles.get(path);
    if (!aEntry) {
      added.push(path);
    } else if (
      aEntry.size !== bEntry.size ||
      (aEntry.hash !== undefined && bEntry.hash !== undefined && aEntry.hash !== bEntry.hash)
    ) {
      changed.push(path);
    }
  }
  for (const path of aFiles.keys()) {
    if (!bFiles.has(path)) removed.push(path);
  }

  const aDirs = new Set(a.dirs);
  const bDirs = new Set(b.dirs);
  for (const dir of bDirs) {
    if (!aDirs.has(dir)) added.push(dir);
  }
  for (const dir of aDirs) {
    if (!bDirs.has(dir)) removed.push(dir);
  }

  added.sort();
  removed.sort();
  changed.sort();

  return { added, removed, changed };
}
