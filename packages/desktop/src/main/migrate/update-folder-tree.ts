/**
 * Folder Tree CRDT Update
 *
 * Updates folder tree CRDT to use Base32 IDs instead of Base64 IDs.
 * This updates both folder IDs and parentId references.
 */

import * as Y from 'yjs';
import * as path from 'path';
import * as fs from 'fs/promises';
import { FolderTreeDoc, LogReader, writeLogHeader, writeLogRecord } from '@notecove/shared';
import type { IdMigrationMap } from './types';
import { MigrationLog } from './log';
import { getNewId } from './id-mapping';
import { NodeFileSystemAdapter } from './node-fs-adapter';

/**
 * Result of updating folder tree
 */
export interface UpdateFolderTreeResult {
  totalFolders: number;
  foldersUpdated: number;
  success: boolean;
  error?: string;
}

/**
 * Options for updating folder tree
 */
export interface UpdateFolderTreeOptions {
  dryRun: boolean;
  verbose: boolean;
  profileId: string | null;
  instanceId: string;
}

/**
 * Update folder tree CRDT with Base32 IDs
 */
export async function updateFolderTree(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: UpdateFolderTreeOptions
): Promise<UpdateFolderTreeResult> {
  const foldersPath = path.join(sdPath, 'folders');
  const logsPath = path.join(foldersPath, 'logs');

  try {
    // Check if already completed (for resume)
    if (log.isCompleted('update-folder-crdt', 'folders')) {
      return {
        totalFolders: Object.keys(idMap.folders).length,
        foldersUpdated: 0,
        success: true,
      };
    }

    await log.logStart('update-folder-crdt', 'folders', { sdPath });

    // Load existing folder tree CRDT
    const folderTreeDoc = new FolderTreeDoc(idMap.sdPath);
    const fsAdapter = new NodeFileSystemAdapter();

    // Read all existing log files
    const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

    const logRecords: Array<{ update: Uint8Array; timestamp: number; sequence: number }> = [];

    for (const logFile of logFiles) {
      // Filter by profile if specified
      if (options.profileId && logFile.profileId !== options.profileId) {
        continue;
      }

      // Parse all records from this log file
      const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
      for (const record of records) {
        logRecords.push({
          update: record.data,
          timestamp: record.timestamp,
          sequence: record.sequence,
        });
      }
    }

    // Apply updates to reconstruct current state
    for (const record of logRecords) {
      Y.applyUpdate(folderTreeDoc.doc, record.update, 'load');
    }

    // Extract all current folders
    const currentFolders = folderTreeDoc.getAllFolders();

    if (options.verbose) {
      console.log(`Found ${currentFolders.length} folders in folder tree`);
    }

    // Check if any folders need migration
    const foldersNeedingMigration = currentFolders.filter((folder) => {
      const mapping = idMap.folders[folder.id];
      return mapping && !mapping.alreadyBase32;
    });

    if (foldersNeedingMigration.length === 0) {
      await log.logComplete('update-folder-crdt', 'folders', {
        message: 'No folders need migration (all already Base32)',
      });
      return {
        totalFolders: currentFolders.length,
        foldersUpdated: 0,
        success: true,
      };
    }

    if (options.dryRun) {
      await log.logComplete('update-folder-crdt', 'folders', {
        message: `Would update ${foldersNeedingMigration.length} folders (dry-run)`,
      });
      return {
        totalFolders: currentFolders.length,
        foldersUpdated: foldersNeedingMigration.length,
        success: true,
      };
    }

    // Create a new folder tree with migrated IDs
    // We'll do this by:
    // 1. Deleting all old folder entries (mark as deleted)
    // 2. Creating new folder entries with Base32 IDs

    const migrationUpdate: Uint8Array[] = [];

    folderTreeDoc.doc.transact(() => {
      // For each folder that needs migration
      for (const folder of currentFolders) {
        const newFolderId = getNewId(idMap, folder.id);
        const newParentId = folder.parentId ? getNewId(idMap, folder.parentId) : null;

        // Delete the old folder entry (if ID changed)
        if (newFolderId !== folder.id) {
          const oldFolder = folderTreeDoc.folders.get(folder.id);
          if (oldFolder) {
            // Remove old entry
            folderTreeDoc.folders.delete(folder.id);
          }
        }

        // Create/update folder with new ID
        const folderMap = new Y.Map<unknown>();
        folderMap.set('id', newFolderId);
        folderMap.set('name', folder.name);
        folderMap.set('parentId', newParentId);
        folderMap.set('sdId', folder.sdId);
        folderMap.set('order', folder.order);
        folderMap.set('deleted', folder.deleted);

        folderTreeDoc.folders.set(newFolderId, folderMap);
      }
    }, 'migration');

    // Capture the update
    const update = Y.encodeStateAsUpdate(folderTreeDoc.doc);
    migrationUpdate.push(update);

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

    await log.logComplete('update-folder-crdt', 'folders', {
      foldersUpdated: foldersNeedingMigration.length,
      totalFolders: currentFolders.length,
    });

    return {
      totalFolders: currentFolders.length,
      foldersUpdated: foldersNeedingMigration.length,
      success: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('update-folder-crdt', 'folders', errorMessage);
    return {
      totalFolders: 0,
      foldersUpdated: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Verify folder tree migration
 */
export async function verifyFolderTreeMigration(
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
    const foldersPath = path.join(sdPath, 'folders');
    const logsPath = path.join(foldersPath, 'logs');

    // Load folder tree
    const folderTreeDoc = new FolderTreeDoc(sdPath);
    const fsAdapter = new NodeFileSystemAdapter();

    // Read all log files
    const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

    // Apply all records to reconstruct current state
    for (const logFile of logFiles) {
      // Filter by profile if specified
      if (profileId && logFile.profileId !== profileId) {
        continue;
      }

      const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
      for (const record of records) {
        Y.applyUpdate(folderTreeDoc.doc, record.data, 'load');
      }
    }

    const folders = folderTreeDoc.getAllFolders();

    // Check that all folder IDs are Base32
    for (const folder of folders) {
      const mapping = idMap.folders[folder.id];

      // If folder is in the migration map, it should have been migrated
      if (mapping) {
        if (folder.id !== mapping.newId) {
          errors.push(
            `Folder ${folder.name} still has old ID ${folder.id} instead of ${mapping.newId}`
          );
        }
      }

      // Check parentId is also migrated
      if (folder.parentId) {
        const parentMapping = idMap.folders[folder.parentId];
        if (parentMapping && folder.parentId !== parentMapping.newId) {
          errors.push(
            `Folder ${folder.name} has old parentId ${folder.parentId} instead of ${parentMapping.newId}`
          );
        }
      }
    }

    // Check for orphaned folders (parent doesn't exist)
    for (const folder of folders) {
      if (folder.parentId && !folder.deleted) {
        const parent = folders.find((f) => f.id === folder.parentId);
        if (!parent) {
          errors.push(`Folder ${folder.name} references non-existent parent ${folder.parentId}`);
        }
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify folder tree: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
