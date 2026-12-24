/**
 * Note Metadata Update
 *
 * Updates note metadata CRDTs to use Base32 folder IDs instead of Base64 IDs.
 * This updates the folderId field in note metadata.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import * as Y from 'yjs';
import * as path from 'path';
import * as fs from 'fs/promises';
import { NoteDoc, LogReader, writeLogHeader, writeLogRecord } from '@notecove/shared';
import type { IdMigrationMap } from './types';
import { MigrationLog } from './log';
import { getNewId } from './id-mapping';
import { getSdFileSystem } from '../storage/sd-file-system';

/**
 * Result of updating note metadata
 */
export interface UpdateNoteMetadataResult {
  totalNotes: number;
  notesUpdated: number;
  success: boolean;
  error?: string;
}

/**
 * Options for updating note metadata
 */
export interface UpdateNoteMetadataOptions {
  dryRun: boolean;
  verbose: boolean;
  profileId: string | null;
  instanceId: string;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Update note metadata CRDTs with Base32 folder IDs
 */
export async function updateNoteMetadata(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: UpdateNoteMetadataOptions
): Promise<UpdateNoteMetadataResult> {
  const notesPath = path.join(sdPath, 'notes');

  try {
    // Check if already completed (for resume)
    if (log.isCompleted('update-note-metadata', 'notes')) {
      return {
        totalNotes: Object.keys(idMap.notes).length,
        notesUpdated: 0,
        success: true,
      };
    }

    await log.logStart('update-note-metadata', 'notes', { sdPath });

    const fsAdapter = getSdFileSystem();
    const noteEntries = Object.values(idMap.notes);
    let notesUpdated = 0;
    let current = 0;

    for (const noteMapping of noteEntries) {
      current++;
      const noteId = noteMapping.newId; // Use the new Base32 ID (notes already renamed)
      options.onProgress?.(
        current,
        noteEntries.length,
        `Processing note ${noteId.substring(0, 8)}...`
      );

      // Determine note directory path (could be flat or sharded)
      const notePath = await findNoteDirectory(notesPath, noteId, fsAdapter);
      if (!notePath) {
        if (options.verbose) {
          console.warn(`Note directory not found for ${noteId}`);
        }
        continue;
      }

      const logsPath = path.join(notePath, 'logs');

      // Check if logs directory exists
      const logsExist = await fsAdapter.exists(logsPath);
      if (!logsExist) {
        if (options.verbose) {
          console.warn(`Logs directory not found for note ${noteId}`);
        }
        continue;
      }

      // Load the note CRDT
      const noteDoc = new NoteDoc(noteId);
      const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

      // Filter by profile if specified
      const relevantLogs = options.profileId
        ? logFiles.filter((f) => f.profileId === options.profileId)
        : logFiles;

      // Apply all records to reconstruct current state
      for (const logFile of relevantLogs) {
        const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
        for (const record of records) {
          Y.applyUpdate(noteDoc.doc, record.data, 'load');
        }
      }

      // Check if note has metadata
      if (!noteDoc.hasMetadata()) {
        if (options.verbose) {
          console.warn(`Note ${noteId} has no metadata`);
        }
        continue;
      }

      // Get current metadata
      const metadata = noteDoc.getMetadata();
      const currentFolderId = metadata.folderId;

      // Check if folderId needs migration
      if (!currentFolderId) {
        // No folder ID, nothing to migrate
        continue;
      }

      const newFolderId = getNewId(idMap, currentFolderId);

      if (newFolderId === currentFolderId) {
        // Folder ID is already Base32 or doesn't need migration
        continue;
      }

      if (options.dryRun) {
        notesUpdated++;
        continue;
      }

      // Update the folderId in the CRDT
      noteDoc.doc.transact(() => {
        noteDoc.metadata.set('folderId', newFolderId);
        noteDoc.metadata.set('modified', Date.now());
      }, 'migration');

      // Capture the update
      const update = Y.encodeStateAsUpdate(noteDoc.doc);

      // Write the migration update to a properly formatted CRDT log file
      const timestamp = Date.now();
      const migrationLogFile = path.join(
        logsPath,
        `${options.profileId || 'migration'}.${options.instanceId}.${timestamp}.crdtlog`
      );

      // Create a properly formatted log file
      const header = writeLogHeader();
      const record = writeLogRecord(timestamp, 0, update); // sequence 0 for migration

      // Concatenate header and record
      const logFile = new Uint8Array(header.length + record.length);
      logFile.set(header, 0);
      logFile.set(record, header.length);

      await fs.writeFile(migrationLogFile, logFile);

      notesUpdated++;

      // Log progress every 100 notes
      if (notesUpdated % 100 === 0) {
        await log.logComplete('update-note-metadata', `progress-${notesUpdated}`, {
          notesUpdated,
        });
      }
    }

    await log.logComplete('update-note-metadata', 'notes', {
      notesUpdated,
      totalNotes: noteEntries.length,
    });

    return {
      totalNotes: noteEntries.length,
      notesUpdated,
      success: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('update-note-metadata', 'notes', errorMessage);
    return {
      totalNotes: 0,
      notesUpdated: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Find note directory (handles both flat and sharded structures)
 */
async function findNoteDirectory(
  notesPath: string,
  noteId: string,
  fs: FileSystemAdapter
): Promise<string | null> {
  // Try sharded path first: {SD}/notes/{a}/{b}/{noteId}/
  const firstChar = noteId.charAt(0);
  const secondChar = noteId.charAt(1);
  const shardedPath = path.join(notesPath, firstChar, secondChar, noteId);

  if (await fs.exists(shardedPath)) {
    return shardedPath;
  }

  // Try flat path: {SD}/notes/{noteId}/
  const flatPath = path.join(notesPath, noteId);

  if (await fs.exists(flatPath)) {
    return flatPath;
  }

  return null;
}

/**
 * Verify note metadata migration
 */
export async function verifyNoteMetadataMigration(
  sdPath: string,
  idMap: IdMigrationMap,
  profileId: string | null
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

    // Sample a few notes to verify migration
    const noteEntries = Object.values(idMap.notes);
    const sampleSize = Math.min(10, noteEntries.length);
    const sampleNotes = noteEntries.slice(0, sampleSize);

    for (const noteMapping of sampleNotes) {
      const noteId = noteMapping.newId;

      // Find note directory
      const notePath = await findNoteDirectory(notesPath, noteId, fsAdapter);
      if (!notePath) {
        warnings.push(`Note directory not found for ${noteId}`);
        continue;
      }

      const logsPath = path.join(notePath, 'logs');

      // Check if logs directory exists
      const logsExist = await fsAdapter.exists(logsPath);
      if (!logsExist) {
        warnings.push(`Logs directory not found for note ${noteId}`);
        continue;
      }

      // Load the note CRDT
      const noteDoc = new NoteDoc(noteId);
      const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

      // Filter by profile if specified
      const relevantLogs = profileId ? logFiles.filter((f) => f.profileId === profileId) : logFiles;

      // Apply all records to reconstruct current state
      for (const logFile of relevantLogs) {
        const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
        for (const record of records) {
          Y.applyUpdate(noteDoc.doc, record.data, 'load');
        }
      }

      // Check if note has metadata
      if (!noteDoc.hasMetadata()) {
        warnings.push(`Note ${noteId} has no metadata`);
        continue;
      }

      // Get current metadata
      const metadata = noteDoc.getMetadata();
      const currentFolderId = metadata.folderId;

      // Check if folderId is Base32 (if it exists)
      if (currentFolderId) {
        const folderMapping = idMap.folders[currentFolderId];
        if (folderMapping && currentFolderId !== folderMapping.newId) {
          errors.push(
            `Note ${noteId} still has old folder ID ${currentFolderId} instead of ${folderMapping.newId}`
          );
        }
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify note metadata: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
