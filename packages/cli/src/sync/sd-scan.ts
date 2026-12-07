/**
 * SD-relative file/empty-leaf-directory enumeration, shared by outbound sync-batch
 * assembly (`sync-agent-bridge.ts`'s `assembleOutboundBatch`) and the manifest builder
 * (`sd-manifest.ts`, gh#111 Phase 3) so both discover exactly the same set of paths from
 * one walk. Extracted from `sync-agent-bridge.ts`'s original `collectFiles` (gh#111
 * Phase 1), behavior unchanged.
 */

import type { FileStats, FileSystemAdapter } from '@notecove/shared';

/** Every top-level item-type directory a full SD scan walks. See `sync-agent-bridge.ts`'s class doc comment for why this is a flat, unconditional list rather than activity-log-derived discovery. */
export const SD_SUBDIRECTORIES = [
  'activity',
  'deleted',
  'profiles',
  'notes',
  'tasks',
  'folders',
  'projects',
  'references',
  'virtual-folders',
  'keys',
] as const;

/** Root-relative marker files that live directly at the SD root, outside every subdirectory above. */
export const SD_ROOT_FILES = ['SD_ID', 'SD-TYPE', 'SD_VERSION'] as const;

/**
 * Recursively collects the relative paths of every file under `dir` (which maps to
 * `relativeDir` relative to the SD root) into `acc`, and the relative path of every empty
 * *leaf* directory (one with zero entries of any kind, confirmed to actually exist by a
 * successful `listFiles`) into `emptyDirs` (gh#111 — e.g. a note's eagerly-created, still-
 * empty `snapshots/`/`attachments/` dir). A directory whose only children are themselves
 * empty subdirectories is NOT a leaf and is not recorded — only the innermost empty
 * directory is, since `mkdir(..., { recursive: true })` on the receiver (see
 * `node-fs-adapter.ts`) reconstructs any needed parent chain from that single leaf path.
 * Directories are descended into; anything that cannot be stat'd is treated as a leaf
 * *file* so that in-memory test adapters that do not model directories still contribute
 * their files.
 *
 * When `fileStats` is given, every leaf file's already-fetched `stat()` result (the one
 * taken here just to tell it apart from a directory) is cached into it by relative path,
 * so a caller that also needs e.g. `.size` (`sd-manifest.ts`'s `buildSdManifest`, gh#111
 * code review: performance) doesn't have to re-stat the same path a second time.
 */
export interface SdEntriesAccumulators {
  acc: Set<string>;
  seenDirs: Set<string>;
  emptyDirs: Set<string>;
  fileStats?: Map<string, FileStats>;
}

/**
 * Bundles `collectSdEntries`'s four accumulator/output parameters into one object
 * (gh#111 code review, Structural finding #8): they're all same-shaped mutable sets/maps
 * threaded through recursive calls, and nothing in the type system stops a caller from
 * transposing bare positional arguments -- bundling them so TypeScript catches a
 * field-name typo instead.
 */
export async function collectSdEntries(
  fs: FileSystemAdapter,
  dir: string,
  relativeDir: string,
  accumulators: SdEntriesAccumulators
): Promise<void> {
  const { acc, seenDirs, emptyDirs, fileStats } = accumulators;
  let names: string[];
  try {
    names = await fs.listFiles(dir);
  } catch {
    return;
  }
  if (names.length === 0) {
    if (relativeDir) emptyDirs.add(relativeDir);
    return;
  }
  for (const name of [...names].sort()) {
    // Skip transient compaction/atomic-write temp files; they are not part of the SD.
    if (name.endsWith('.tmp')) continue;
    const full = fs.joinPath(dir, name);
    const rel = relativeDir ? `${relativeDir}/${name}` : name;
    let stat;
    try {
      stat = await fs.stat(full);
    } catch {
      stat = undefined;
    }
    if (stat && stat.isDirectory) {
      if (seenDirs.has(full)) continue;
      seenDirs.add(full);
      await collectSdEntries(fs, full, rel, accumulators);
    } else {
      acc.add(rel);
      if (stat) fileStats?.set(rel, stat);
    }
  }
}

/**
 * Walks every top-level SD subdirectory (`SD_SUBDIRECTORIES`) plus the three root marker
 * files (`SD_ROOT_FILES`, which live outside the subdirectory walk). Root marker files are
 * added as candidates unconditionally — callers that `stat` each candidate before relying
 * on it (as `assembleOutboundBatch`'s `offerFile` and `sd-manifest.ts`'s `buildSdManifest`
 * both do) tolerate one being absent on a fresh/partial SD. `fileStats` has no entry for
 * these, since they're never walked -- only for paths `collectSdEntries` actually stat'd.
 */
export async function collectAllSdPaths(
  fs: FileSystemAdapter,
  root: string
): Promise<{ files: Set<string>; emptyDirs: Set<string>; fileStats: Map<string, FileStats> }> {
  const files = new Set<string>();
  const emptyDirs = new Set<string>();
  const fileStats = new Map<string, FileStats>();

  for (const rootFile of SD_ROOT_FILES) {
    files.add(rootFile);
  }

  for (const sub of SD_SUBDIRECTORIES) {
    await collectSdEntries(fs, fs.joinPath(root, sub), sub, {
      acc: files,
      seenDirs: new Set(),
      emptyDirs,
      fileStats,
    });
  }

  return { files, emptyDirs, fileStats };
}
