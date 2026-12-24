/**
 * Note Directory Sharding
 *
 * Migrates note directories from flat structure to sharded structure.
 * Flat:    {SD}/notes/{noteId}/
 * Sharded: {SD}/notes/{a}/{b}/{noteId}/
 *
 * Note: This runs AFTER Base32 ID migration, so all noteIds are already Base32.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import * as path from 'path';
import * as fs from 'fs/promises';
import type { IdMigrationMap } from './types';
import { MigrationLog } from './log';
import { getSdFileSystem } from '../storage/sd-file-system';

/**
 * Result of sharding notes
 */
export interface ShardNotesResult {
  totalNotes: number;
  notesSharded: number;
  notesAlreadySharded: number;
  notesFailed: number;
  success: boolean;
  error?: string;
}

/**
 * Options for sharding notes
 */
export interface ShardNotesOptions {
  dryRun: boolean;
  verbose: boolean;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Shard note directories
 */
export async function shardNoteDirectories(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: ShardNotesOptions
): Promise<ShardNotesResult> {
  const notesPath = path.join(sdPath, 'notes');

  try {
    // Check if already completed (for resume)
    if (log.isCompleted('shard-note-dir', 'notes')) {
      return {
        totalNotes: Object.keys(idMap.notes).length,
        notesSharded: 0,
        notesAlreadySharded: 0,
        notesFailed: 0,
        success: true,
      };
    }

    await log.logStart('shard-note-dir', 'notes', { sdPath });

    const fsAdapter = getSdFileSystem();

    // Scan for flat structure notes
    const flatNotes = await scanFlatNotes(notesPath, fsAdapter);

    if (options.verbose) {
      console.log(`Found ${flatNotes.length} notes in flat structure`);
    }

    if (flatNotes.length === 0) {
      await log.logComplete('shard-note-dir', 'notes', {
        message: 'No notes need sharding (all already sharded)',
      });
      return {
        totalNotes: Object.keys(idMap.notes).length,
        notesSharded: 0,
        notesAlreadySharded: Object.keys(idMap.notes).length,
        notesFailed: 0,
        success: true,
      };
    }

    if (options.dryRun) {
      await log.logComplete('shard-note-dir', 'notes', {
        message: `Would shard ${flatNotes.length} notes (dry-run)`,
      });
      return {
        totalNotes: Object.keys(idMap.notes).length,
        notesSharded: flatNotes.length,
        notesAlreadySharded: 0,
        notesFailed: 0,
        success: true,
      };
    }

    let notesSharded = 0;
    let notesFailed = 0;
    let current = 0;

    for (const noteId of flatNotes) {
      current++;
      options.onProgress?.(current, flatNotes.length, `Sharding note ${noteId.substring(0, 8)}...`);

      const flatPath = path.join(notesPath, noteId);
      const shardedPath = getShardedPath(notesPath, noteId);

      try {
        // Create shard directories
        await fs.mkdir(path.dirname(shardedPath), { recursive: true });

        // Move directory
        await fs.rename(flatPath, shardedPath);

        // Verify the move succeeded
        const exists = await fsAdapter.exists(shardedPath);
        if (!exists) {
          throw new Error(`Sharded directory not found after move: ${shardedPath}`);
        }

        notesSharded++;

        // Log progress every 100 notes
        if (notesSharded % 100 === 0) {
          await log.logComplete('shard-note-dir', `progress-${notesSharded}`, {
            notesSharded,
          });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await log.logFailed('shard-note-dir', noteId, errorMessage);
        notesFailed++;

        if (options.verbose) {
          console.error(`Failed to shard note ${noteId}: ${errorMessage}`);
        }
      }
    }

    await log.logComplete('shard-note-dir', 'notes', {
      notesSharded,
      notesFailed,
      totalNotes: flatNotes.length,
    });

    return {
      totalNotes: Object.keys(idMap.notes).length,
      notesSharded,
      notesAlreadySharded: Object.keys(idMap.notes).length - flatNotes.length,
      notesFailed,
      success: notesFailed === 0,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('shard-note-dir', 'notes', errorMessage);
    return {
      totalNotes: 0,
      notesSharded: 0,
      notesAlreadySharded: 0,
      notesFailed: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Scan for notes in flat structure
 */
async function scanFlatNotes(notesPath: string, fs: FileSystemAdapter): Promise<string[]> {
  const flatNotes: string[] = [];

  const exists = await fs.exists(notesPath);
  if (!exists) {
    return flatNotes;
  }

  const entries = await fs.listFiles(notesPath);

  for (const entry of entries) {
    const entryPath = path.join(notesPath, entry);
    const stat = await fs.stat(entryPath);

    if (!stat.isDirectory) {
      continue;
    }

    // If this is a single-character directory, it's a shard, skip it
    if (entry.length === 1) {
      continue;
    }

    // This is a note directory in flat structure
    flatNotes.push(entry);
  }

  return flatNotes;
}

/**
 * Get sharded path for a noteId
 */
function getShardedPath(notesPath: string, noteId: string): string {
  const firstChar = noteId.charAt(0);
  const secondChar = noteId.charAt(1);
  return path.join(notesPath, firstChar, secondChar, noteId);
}

/**
 * Verify note sharding
 */
export async function verifyNoteSharding(
  sdPath: string,
  idMap: IdMigrationMap
): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const notesPath = path.join(sdPath, 'notes');
    const fsAdapter = getSdFileSystem();

    // Check that no flat notes remain
    const flatNotes = await scanFlatNotes(notesPath, fsAdapter);

    if (flatNotes.length > 0) {
      errors.push(`Found ${flatNotes.length} notes still in flat structure:`);
      for (const noteId of flatNotes.slice(0, 10)) {
        errors.push(`  - ${noteId}`);
      }
      if (flatNotes.length > 10) {
        errors.push(`  ... and ${flatNotes.length - 10} more`);
      }
    }

    // Verify all notes are in sharded structure
    const noteEntries = Object.values(idMap.notes);
    let notesChecked = 0;

    for (const noteMapping of noteEntries) {
      notesChecked++;
      const noteId = noteMapping.newId;

      // Check sharded path
      const shardedPath = getShardedPath(notesPath, noteId);
      const exists = await fsAdapter.exists(shardedPath);

      if (!exists) {
        // Check if it's in flat structure (shouldn't be)
        const flatPath = path.join(notesPath, noteId);
        const flatExists = await fsAdapter.exists(flatPath);

        if (flatExists) {
          errors.push(`Note ${noteId} found in flat structure, should be sharded`);
        } else {
          warnings.push(`Note ${noteId} not found in either flat or sharded structure`);
        }
      }

      // Sample check (don't check all notes if there are many)
      if (notesChecked >= 100) {
        break;
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify note sharding: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
