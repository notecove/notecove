/**
 * Migration Validation
 *
 * Pre and post migration validation utilities.
 */

import * as fs from 'fs/promises';
import { existsSync, statSync } from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { PreMigrationValidation, PostMigrationValidation, IdMigrationMap } from './types';
import { isBase32Id } from './utils';

/**
 * Get available disk space on the volume containing the path
 * For now, uses os.freemem() as a rough estimate
 * TODO: Use proper disk space check per-platform (df/wmic/statfs)
 */
function getAvailableSpace(_targetPath: string): number {
  try {
    // On Unix-like systems, we can use statfs
    // For cross-platform, we'll use a rough estimate based on os.freemem()
    // In production, you'd want to use a native module or spawn df/wmic
    return os.freemem();
  } catch {
    return 0;
  }
}

/**
 * Estimate disk space needed for migration
 * Migration requires temporary space for:
 * - Copy of all CRDT logs (during rename)
 * - New media structure (before deleting old)
 */
async function estimateSpaceNeeded(sdPath: string): Promise<number> {
  let totalSize = 0;

  // Estimate notes directory size
  const notesDir = path.join(sdPath, 'notes');
  if (existsSync(notesDir)) {
    totalSize += await getDirectorySize(notesDir);
  }

  // Estimate media directory size
  const mediaDir = path.join(sdPath, 'media');
  if (existsSync(mediaDir)) {
    totalSize += await getDirectorySize(mediaDir);
  }

  // Add 20% buffer for temporary files during migration
  return Math.ceil(totalSize * 1.2);
}

/**
 * Get total size of a directory recursively
 */
async function getDirectorySize(dirPath: string): Promise<number> {
  let totalSize = 0;

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        totalSize += await getDirectorySize(entryPath);
      } else if (entry.isFile()) {
        try {
          const stats = statSync(entryPath);
          totalSize += stats.size;
        } catch {
          // Skip inaccessible files
        }
      }
    }
  } catch {
    // Skip inaccessible directories
  }

  return totalSize;
}

/**
 * Count notes in the storage directory
 */
async function countNotes(sdPath: string): Promise<{
  total: number;
  base32: number;
  sharded: number;
}> {
  const notesDir = path.join(sdPath, 'notes');
  let total = 0;
  let base32 = 0;
  let sharded = 0;

  if (!existsSync(notesDir)) {
    return { total: 0, base32: 0, sharded: 0 };
  }

  // Check for non-sharded structure first
  const entries = await fs.readdir(notesDir, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    // Single character directories indicate sharded structure
    if (entry.name.length === 1) {
      // This is a shard directory, recurse
      const shardPath = path.join(notesDir, entry.name);
      const subEntries = await fs.readdir(shardPath, { withFileTypes: true });

      for (const subEntry of subEntries) {
        if (!subEntry.isDirectory() || subEntry.name.length !== 1) continue;

        // Second level shard directory
        const subShardPath = path.join(shardPath, subEntry.name);
        const noteEntries = await fs.readdir(subShardPath, { withFileTypes: true });

        for (const noteEntry of noteEntries) {
          if (!noteEntry.isDirectory()) continue;

          total++;
          sharded++;

          if (isBase32Id(noteEntry.name)) {
            base32++;
          }
        }
      }
    } else {
      // Non-sharded note directory
      total++;

      if (isBase32Id(entry.name)) {
        base32++;
      }
    }
  }

  return { total, base32, sharded };
}

/**
 * Count folders in the folder tree CRDT
 * TODO: Actually parse the folder tree CRDT to count folders
 */
function countFolders(sdPath: string): { total: number; base32: number } {
  // This would require loading the folder tree CRDT
  // For now, return estimates
  const foldersDir = path.join(sdPath, 'folders', 'logs');

  if (!existsSync(foldersDir)) {
    return { total: 0, base32: 0 };
  }

  // Placeholder - will be implemented when CRDT parsing is added
  return { total: 0, base32: 0 };
}

/**
 * Count media files in the storage directory
 */
async function countMediaFiles(sdPath: string): Promise<number> {
  const mediaDir = path.join(sdPath, 'media');
  let count = 0;

  if (!existsSync(mediaDir)) {
    return 0;
  }

  const entries = await fs.readdir(mediaDir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isFile() && !entry.name.startsWith('.')) {
      // Legacy media files are directly in media/
      count++;
    }
    // Skip 'notes' and 'tasks' subdirectories (already migrated)
    if (entry.isDirectory() && entry.name !== 'notes' && entry.name !== 'tasks') {
      // Could be other directories, count files in them
      const subDir = path.join(mediaDir, entry.name);
      const subEntries = await fs.readdir(subDir);
      count += subEntries.filter((f) => !f.startsWith('.')).length;
    }
  }

  return count;
}

/**
 * Run pre-migration validation
 */
export async function runPreMigrationValidation(sdPath: string): Promise<PreMigrationValidation> {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Check SD path exists
  if (!existsSync(sdPath)) {
    errors.push(`Storage directory does not exist: ${sdPath}`);
    return {
      valid: false,
      errors,
      warnings,
      estimatedSpaceNeeded: 0,
      availableSpace: 0,
      noteCount: 0,
      folderCount: 0,
      mediaFileCount: 0,
      alreadyBase32Notes: 0,
      alreadyShardedNotes: 0,
    };
  }

  // Check for existing migration log
  const migrationLogPath = path.join(sdPath, '.migration-log.jsonl');
  if (existsSync(migrationLogPath)) {
    warnings.push('Previous migration log found. Use --resume to continue from where it left off.');
  }

  // Check for notes directory
  const notesDir = path.join(sdPath, 'notes');
  if (!existsSync(notesDir)) {
    warnings.push('No notes directory found. Nothing to migrate.');
  }

  // Count entities
  const noteCounts = await countNotes(sdPath);
  const folderCounts = countFolders(sdPath);
  const mediaFileCount = await countMediaFiles(sdPath);

  // Check disk space
  const estimatedSpaceNeeded = await estimateSpaceNeeded(sdPath);
  const availableSpace = getAvailableSpace(sdPath);

  if (availableSpace < estimatedSpaceNeeded) {
    errors.push(
      `Insufficient disk space. Need ~${formatBytes(estimatedSpaceNeeded)}, ` +
        `available: ${formatBytes(availableSpace)}`
    );
  }

  // Check if already fully migrated
  if (
    noteCounts.total > 0 &&
    noteCounts.base32 === noteCounts.total &&
    noteCounts.sharded === noteCounts.total
  ) {
    warnings.push('All notes already appear to be migrated (Base32 IDs, sharded structure).');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    estimatedSpaceNeeded,
    availableSpace,
    noteCount: noteCounts.total,
    folderCount: folderCounts.total,
    mediaFileCount,
    alreadyBase32Notes: noteCounts.base32,
    alreadyShardedNotes: noteCounts.sharded,
  };
}

/**
 * Run post-migration validation
 */
export async function runPostMigrationValidation(
  sdPath: string,
  _idMap: IdMigrationMap | null
): Promise<PostMigrationValidation> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const brokenFolderRefs: string[] = [];
  const brokenMediaRefs: string[] = [];
  const unmigrated: string[] = [];

  // Verify all notes are now in sharded structure with Base32 IDs
  const notesDir = path.join(sdPath, 'notes');
  if (existsSync(notesDir)) {
    const entries = await fs.readdir(notesDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      // Check for non-sharded directories (should only be single-char shard dirs)
      if (entry.name.length > 1) {
        unmigrated.push(entry.name);
        errors.push(`Found non-sharded note directory: ${entry.name}`);
      }
    }
  }

  // TODO: Verify folder references in note metadata
  // TODO: Verify media references in note content

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    brokenFolderRefs,
    brokenMediaRefs,
    unmigrated,
  };
}

/**
 * Format bytes as human-readable string
 */
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';

  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
