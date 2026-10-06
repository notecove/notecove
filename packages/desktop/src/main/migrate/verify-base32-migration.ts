/**
 * Base32 ID Migration Verification
 *
 * Comprehensive verification that all IDs have been migrated from Base64 to Base32.
 * This includes note directories, folder tree, and note metadata.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import * as path from 'path';
import type { IdMigrationMap } from './types';
import { verifyNoteRenames } from './rename-notes';
import { verifyFolderTreeMigration } from './update-folder-tree';
import { verifyNoteMetadataMigration } from './update-note-metadata';
import { getSdFileSystem } from '../storage/sd-file-system';
import { isBase32Id } from './utils';

/**
 * Comprehensive verification result
 */
export interface Base32MigrationVerificationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  statistics: {
    totalNotes: number;
    notesWithBase32Ids: number;
    totalFolders: number;
    foldersWithBase32Ids: number;
    notesWithBase32FolderRefs: number;
    brokenFolderReferences: number;
  };
}

/**
 * Verify comprehensive Base32 ID migration
 */
export async function verifyBase32Migration(
  sdPath: string,
  idMap: IdMigrationMap,
  profileId: string | null
): Promise<Base32MigrationVerificationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const statistics = {
    totalNotes: Object.keys(idMap.notes).length,
    notesWithBase32Ids: 0,
    totalFolders: Object.keys(idMap.folders).length,
    foldersWithBase32Ids: 0,
    notesWithBase32FolderRefs: 0,
    brokenFolderReferences: 0,
  };

  // 1. Verify note directory renames
  const noteRenamesResult = await verifyNoteRenames(sdPath, idMap);
  if (!noteRenamesResult.valid) {
    errors.push('Note directory verification failed:');
    errors.push(...noteRenamesResult.errors.map((e) => `  - ${e}`));
  } else {
    statistics.notesWithBase32Ids = statistics.totalNotes;
  }
  warnings.push(...noteRenamesResult.warnings.map((w) => `Note renames: ${w}`));

  // 2. Verify folder tree CRDT
  const folderTreeResult = await verifyFolderTreeMigration(sdPath, idMap, profileId);
  if (!folderTreeResult.valid) {
    errors.push('Folder tree verification failed:');
    errors.push(...folderTreeResult.errors.map((e) => `  - ${e}`));
  } else {
    statistics.foldersWithBase32Ids = statistics.totalFolders;
  }
  warnings.push(...folderTreeResult.warnings.map((w) => `Folder tree: ${w}`));

  // 3. Verify note metadata folder references
  const noteMetadataResult = await verifyNoteMetadataMigration(sdPath, idMap, profileId);
  if (!noteMetadataResult.valid) {
    errors.push('Note metadata verification failed:');
    errors.push(...noteMetadataResult.errors.map((e) => `  - ${e}`));
  }
  warnings.push(...noteMetadataResult.warnings.map((w) => `Note metadata: ${w}`));

  // 4. Additional verification: Check for any remaining Base64 IDs in note directories
  const fsAdapter = getSdFileSystem();
  const notesPath = path.join(sdPath, 'notes');

  try {
    const noteDirectories = await scanNoteDirectories(notesPath, fsAdapter);
    let base64NotesFound = 0;

    for (const noteDir of noteDirectories) {
      if (!isBase32Id(noteDir)) {
        base64NotesFound++;
        errors.push(`Found note directory with non-Base32 ID: ${noteDir}`);
      }
    }

    if (base64NotesFound === 0) {
      statistics.notesWithBase32Ids = noteDirectories.length;
    }
  } catch (error) {
    warnings.push(
      `Could not scan note directories: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  // 5. Verify no broken folder references
  // This is already covered by verifyNoteMetadataMigration which checks
  // that all folderId references exist in the folder tree

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    statistics,
  };
}

/**
 * Scan note directories (handles both flat and sharded structures)
 */
async function scanNoteDirectories(notesPath: string, fs: FileSystemAdapter): Promise<string[]> {
  const noteDirectories: string[] = [];

  const exists = await fs.exists(notesPath);
  if (!exists) {
    return noteDirectories;
  }

  const entries = await fs.listFiles(notesPath);

  for (const entry of entries) {
    const entryPath = path.join(notesPath, entry);
    const stat = await fs.stat(entryPath);

    if (!stat.isDirectory) {
      continue;
    }

    // Check if this is a shard directory (single character)
    if (entry.length === 1) {
      // Scan sharded structure: notes/{a}/{b}/{noteId}/
      const firstLevelDirs = await fs.listFiles(entryPath);

      for (const secondChar of firstLevelDirs) {
        const secondLevelPath = path.join(entryPath, secondChar);
        const secondStat = await fs.stat(secondLevelPath);

        if (!secondStat.isDirectory || secondChar.length !== 1) {
          continue;
        }

        const noteDirs = await fs.listFiles(secondLevelPath);

        for (const noteDir of noteDirs) {
          const notePath = path.join(secondLevelPath, noteDir);
          const noteStat = await fs.stat(notePath);

          if (noteStat.isDirectory) {
            noteDirectories.push(noteDir);
          }
        }
      }
    } else {
      // This is a flat structure note directory
      noteDirectories.push(entry);
    }
  }

  return noteDirectories;
}

/**
 * Generate a human-readable migration report
 */
export function generateMigrationReport(
  result: Base32MigrationVerificationResult,
  idMap: IdMigrationMap
): string {
  const lines: string[] = [];

  lines.push('='.repeat(80));
  lines.push('Base32 ID Migration Verification Report');
  lines.push('='.repeat(80));
  lines.push('');

  // Overall status
  if (result.valid) {
    lines.push('✓ Migration Status: PASSED');
  } else {
    lines.push('✗ Migration Status: FAILED');
  }
  lines.push('');

  // Statistics
  lines.push('Migration Statistics:');
  lines.push('-'.repeat(80));
  lines.push(
    `  Notes:          ${result.statistics.notesWithBase32Ids}/${result.statistics.totalNotes} migrated to Base32`
  );
  lines.push(
    `  Folders:        ${result.statistics.foldersWithBase32Ids}/${result.statistics.totalFolders} migrated to Base32`
  );

  const notesAlreadyBase32 = Object.values(idMap.notes).filter((n) => n.alreadyBase32).length;
  const foldersAlreadyBase32 = Object.values(idMap.folders).filter((f) => f.alreadyBase32).length;

  lines.push(`  Already Base32: ${notesAlreadyBase32} notes, ${foldersAlreadyBase32} folders`);
  lines.push('');

  // Errors
  if (result.errors.length > 0) {
    lines.push('Errors:');
    lines.push('-'.repeat(80));
    for (const error of result.errors) {
      lines.push(`  ${error}`);
    }
    lines.push('');
  }

  // Warnings
  if (result.warnings.length > 0) {
    lines.push('Warnings:');
    lines.push('-'.repeat(80));
    for (const warning of result.warnings) {
      lines.push(`  ${warning}`);
    }
    lines.push('');
  }

  // Summary
  lines.push('Summary:');
  lines.push('-'.repeat(80));
  if (result.valid) {
    lines.push('  All IDs successfully migrated to Base32 format.');
    lines.push('  Note directories, folder tree, and metadata are consistent.');
  } else {
    lines.push('  Migration verification failed. Please review errors above.');
    lines.push('  Do not proceed with subsequent migration phases until resolved.');
  }

  lines.push('='.repeat(80));

  return lines.join('\n');
}
