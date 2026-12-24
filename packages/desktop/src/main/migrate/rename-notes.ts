/**
 * Note Directory Renaming
 *
 * Renames note directories from Base64 IDs to Base32 IDs.
 * This is Phase 2 of the migration (before sharding).
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { IdMigrationMap } from './types';
import { MigrationLog } from './log';
import { renameDirectoryAtomic } from './utils';

/**
 * Result of renaming a single note
 */
export interface RenameNoteResult {
  oldId: string;
  newId: string;
  oldPath: string;
  newPath: string;
  success: boolean;
  error?: string;
  skipped?: boolean;
  reason?: string;
}

/**
 * Options for renaming notes
 */
export interface RenameNotesOptions {
  dryRun: boolean;
  verbose: boolean;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Rename all note directories according to the ID mapping
 */
export async function renameNoteDirectories(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: RenameNotesOptions
): Promise<{
  total: number;
  renamed: number;
  skipped: number;
  failed: number;
  results: RenameNoteResult[];
}> {
  const notesPath = path.join(sdPath, 'notes');
  const results: RenameNoteResult[] = [];

  // Get all notes that need renaming
  const notesToRename = Object.values(idMap.notes).filter((note) => !note.alreadyBase32);

  const stats = {
    total: notesToRename.length,
    renamed: 0,
    skipped: 0,
    failed: 0,
    results,
  };

  let current = 0;

  for (const noteMapping of notesToRename) {
    current++;
    const { oldId, newId } = noteMapping;

    options.onProgress?.(current, stats.total, `Renaming ${oldId.substring(0, 8)}...`);

    // Check if already completed (for resume)
    if (log.isCompleted('rename-note-dir', oldId)) {
      results.push({
        oldId,
        newId,
        oldPath: '',
        newPath: '',
        success: true,
        skipped: true,
        reason: 'already completed',
      });
      stats.skipped++;
      continue;
    }

    // Try to find the note in flat or sharded structure
    const oldPath = await findNotePath(notesPath, oldId);
    if (!oldPath) {
      await log.logFailed('rename-note-dir', oldId, 'Note directory not found');
      results.push({
        oldId,
        newId,
        oldPath: '',
        newPath: '',
        success: false,
        error: 'Note directory not found',
      });
      stats.failed++;
      continue;
    }

    // Determine new path (keep in same location for now - flat or sharded)
    const parentDir = path.dirname(oldPath);
    const newPath = path.join(parentDir, newId);

    // Check if target already exists
    const targetExists = await fs
      .access(newPath)
      .then(() => true)
      .catch(() => false);

    if (targetExists) {
      await log.logFailed('rename-note-dir', oldId, `Target directory ${newId} already exists`);
      results.push({
        oldId,
        newId,
        oldPath,
        newPath,
        success: false,
        error: 'Target directory already exists',
      });
      stats.failed++;
      continue;
    }

    // Perform the rename
    if (options.dryRun) {
      await log.logStart('rename-note-dir', oldId, { oldPath, newPath });
      results.push({
        oldId,
        newId,
        oldPath,
        newPath,
        success: true,
        skipped: true,
        reason: 'dry-run',
      });
      stats.skipped++;
    } else {
      await log.logStart('rename-note-dir', oldId, { oldPath, newPath });

      const renameResult = await renameDirectoryAtomic(oldPath, newPath);

      if (renameResult.success) {
        await log.logComplete('rename-note-dir', oldId, { oldPath, newPath });
        results.push({
          oldId,
          newId,
          oldPath,
          newPath,
          success: true,
        });
        stats.renamed++;
      } else {
        const errorMessage = renameResult.error || 'Unknown error';
        await log.logFailed('rename-note-dir', oldId, errorMessage);
        results.push({
          oldId,
          newId,
          oldPath,
          newPath,
          success: false,
          error: errorMessage,
        });
        stats.failed++;
      }
    }
  }

  return stats;
}

/**
 * Find a note directory in flat or sharded structure
 */
async function findNotePath(notesPath: string, noteId: string): Promise<string | null> {
  // Try flat structure first
  const flatPath = path.join(notesPath, noteId);
  const flatExists = await fs
    .stat(flatPath)
    .then((stat) => stat.isDirectory())
    .catch(() => false);

  if (flatExists) {
    return flatPath;
  }

  // Try sharded structure
  const firstChar = noteId.charAt(0);
  const secondChar = noteId.charAt(1);
  const shardedPath = path.join(notesPath, firstChar, secondChar, noteId);
  const shardedExists = await fs
    .stat(shardedPath)
    .then((stat) => stat.isDirectory())
    .catch(() => false);

  if (shardedExists) {
    return shardedPath;
  }

  return null;
}

/**
 * Verify that all notes have been renamed correctly
 */
export async function verifyNoteRenames(
  sdPath: string,
  idMap: IdMigrationMap
): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const notesPath = path.join(sdPath, 'notes');

  // Check that all old IDs are gone and new IDs exist
  for (const noteMapping of Object.values(idMap.notes)) {
    const { oldId, newId, alreadyBase32 } = noteMapping;

    if (alreadyBase32) {
      // Should still exist with same ID
      const notePath = await findNotePath(notesPath, oldId);
      if (!notePath) {
        warnings.push(`Note ${oldId} (already Base32) not found`);
      }
    } else {
      // Old ID should be gone
      const oldPath = await findNotePath(notesPath, oldId);
      if (oldPath) {
        errors.push(`Old note directory ${oldId} still exists at ${oldPath}`);
      }

      // New ID should exist
      const newPath = await findNotePath(notesPath, newId);
      if (!newPath) {
        errors.push(`New note directory ${newId} not found`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
