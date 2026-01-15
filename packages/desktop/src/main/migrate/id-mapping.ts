/**
 * ID Mapping Functions
 *
 * Creates mappings from legacy Base64 IDs to new Base32 IDs.
 * Used during migration to track ID conversions.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { IdMigrationMap } from './types';
import { isBase32Id, isBase64Id, generateBase32Id, readJsonFile, writeJsonFile } from './utils';
import { MigrationLog } from './log';

/**
 * Result of a note scan
 */
interface NoteScanResult {
  noteId: string;
  notePath: string;
  isBase32: boolean;
  isBase64: boolean;
  metadataPath: string | null;
  folderId: string | null;
}

/**
 * Result of a folder scan
 */
interface FolderScanResult {
  folderId: string;
  name: string;
  parentId: string | null;
  isBase32: boolean;
  isBase64: boolean;
}

/**
 * Scan notes directory and return all note directories
 */
export async function scanNotes(sdPath: string): Promise<NoteScanResult[]> {
  const notesPath = path.join(sdPath, 'notes');
  const results: NoteScanResult[] = [];

  try {
    await fs.access(notesPath);
  } catch {
    // Notes directory doesn't exist
    return results;
  }

  // Check for flat structure (legacy) or sharded structure
  const entries = await fs.readdir(notesPath, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    // Check if this is a sharded directory (single character) or a note directory
    if (entry.name.length === 1) {
      // This is a sharded directory - scan recursively
      const shardResults = await scanShardedNotes(notesPath, entry.name);
      results.push(...shardResults);
    } else {
      // This is a direct note directory (flat structure)
      const noteResult = await analyzeNoteDirectory(notesPath, entry.name);
      if (noteResult) {
        results.push(noteResult);
      }
    }
  }

  return results;
}

/**
 * Scan sharded notes directory structure
 */
async function scanShardedNotes(notesPath: string, firstChar: string): Promise<NoteScanResult[]> {
  const results: NoteScanResult[] = [];
  const firstDir = path.join(notesPath, firstChar);

  try {
    const secondDirs = await fs.readdir(firstDir, { withFileTypes: true });

    for (const secondEntry of secondDirs) {
      if (!secondEntry.isDirectory()) continue;
      if (secondEntry.name.length !== 1) continue;

      const secondDir = path.join(firstDir, secondEntry.name);
      const noteDirs = await fs.readdir(secondDir, { withFileTypes: true });

      for (const noteEntry of noteDirs) {
        if (!noteEntry.isDirectory()) continue;

        const noteResult = await analyzeNoteDirectory(secondDir, noteEntry.name);
        if (noteResult) {
          results.push(noteResult);
        }
      }
    }
  } catch {
    // Shard directory doesn't exist or can't be read
  }

  return results;
}

/**
 * Analyze a single note directory
 */
async function analyzeNoteDirectory(
  parentPath: string,
  noteId: string
): Promise<NoteScanResult | null> {
  const notePath = path.join(parentPath, noteId);

  // Skip if not a directory
  try {
    const stat = await fs.stat(notePath);
    if (!stat.isDirectory()) return null;
  } catch {
    return null;
  }

  // Check ID format (prioritize Base32 since it's the target format)
  const isBase32 = isBase32Id(noteId);
  const isBase64 = !isBase32 && isBase64Id(noteId);

  // Look for metadata file to find folder ID
  let metadataPath: string | null = null;
  const folderId: string | null = null;

  // Try reading metadata from snapshots
  const snapshotsPath = path.join(notePath, 'snapshots');
  try {
    const snapshots = await fs.readdir(snapshotsPath);
    const metaSnapshot = snapshots.find((f) => f.endsWith('.snapshot'));
    if (metaSnapshot) {
      metadataPath = path.join(snapshotsPath, metaSnapshot);
      // We'll extract folderId later when we have proper CRDT parsing
    }
  } catch {
    // No snapshots directory
  }

  return {
    noteId,
    notePath,
    isBase32,
    isBase64,
    metadataPath,
    folderId,
  };
}

/**
 * Scan folder tree CRDT for folder IDs
 */
export async function scanFolders(sdPath: string): Promise<FolderScanResult[]> {
  const results: FolderScanResult[] = [];
  const foldersPath = path.join(sdPath, 'folders');
  const logsPath = path.join(foldersPath, 'logs');

  try {
    await fs.access(logsPath);
  } catch {
    return results;
  }

  try {
    // Dynamically import to avoid build-time dependencies
    const shared = await import('@notecove/shared');
    const { NodeFileSystemAdapter } = await import('./node-fs-adapter');
    const Y = await import('yjs');

    const { FolderTreeDoc, LogReader } = shared;

    // Load folder tree CRDT
    const folderTreeDoc = new FolderTreeDoc(sdPath);
    const fsAdapter = new NodeFileSystemAdapter();

    // Read all log files
    const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

    // Apply all records to reconstruct current state
    for (const logFile of logFiles) {
      const records = await LogReader.readAllRecords(logFile.path, fsAdapter);
      for (const record of records) {
        Y.applyUpdate(folderTreeDoc.doc, record.data, 'load');
      }
    }

    // Extract all folders
    const folders = folderTreeDoc.getAllFolders();

    for (const folder of folders) {
      results.push({
        folderId: folder.id,
        name: folder.name,
        parentId: folder.parentId,
        isBase32: isBase32Id(folder.id),
        isBase64: !isBase32Id(folder.id) && isBase64Id(folder.id),
      });
    }
  } catch (error) {
    // If we can't load the CRDT, return empty (no folders to migrate)
    console.warn(
      `Could not scan folders: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return results;
}

/**
 * Create an ID migration map for all notes and folders in the SD
 */
export async function createIdMapping(
  sdPath: string,
  profileId: string | null,
  log: MigrationLog,
  options: {
    dryRun: boolean;
    verbose: boolean;
    onProgress?: (current: number, total: number, message?: string) => void;
  }
): Promise<IdMigrationMap> {
  const mapPath = path.join(sdPath, '.migration-id-map.json');

  // Check if we already have a map (for resume)
  const existingMap = await readJsonFile<IdMigrationMap>(mapPath);
  if (existingMap && existingMap.version === 1) {
    if (options.verbose) {
      console.log(`Using existing ID map with ${Object.keys(existingMap.notes).length} notes`);
    }
    return existingMap;
  }

  // Initialize the map
  const idMap: IdMigrationMap = {
    version: 1,
    createdAt: Date.now(),
    profileId,
    sdPath,
    notes: {},
    folders: {},
    base64ToBase32: {},
    base32ToBase64: {},
  };

  // Scan notes
  const notes = await scanNotes(sdPath);
  const total = notes.length;
  let current = 0;

  await log.logStart('create-id-map', 'notes', { count: notes.length });

  for (const note of notes) {
    current++;
    options.onProgress?.(current, total, `Processing note ${note.noteId.substring(0, 8)}...`);

    if (note.isBase32) {
      // Already Base32 - keep the same ID
      idMap.notes[note.noteId] = {
        oldId: note.noteId,
        newId: note.noteId,
        alreadyBase32: true,
      };
    } else {
      // Need to generate new Base32 ID
      const newId = generateBase32Id();
      idMap.notes[note.noteId] = {
        oldId: note.noteId,
        newId,
        alreadyBase32: false,
      };
      idMap.base64ToBase32[note.noteId] = newId;
      idMap.base32ToBase64[newId] = note.noteId;
    }
  }

  // Scan folders (will be implemented with CRDT parsing)
  const folders = await scanFolders(sdPath);
  for (const folder of folders) {
    if (folder.isBase32) {
      idMap.folders[folder.folderId] = {
        oldId: folder.folderId,
        newId: folder.folderId,
        alreadyBase32: true,
      };
    } else {
      const newId = generateBase32Id();
      idMap.folders[folder.folderId] = {
        oldId: folder.folderId,
        newId,
        alreadyBase32: false,
      };
      idMap.base64ToBase32[folder.folderId] = newId;
      idMap.base32ToBase64[newId] = folder.folderId;
    }
  }

  // Save the map
  if (!options.dryRun) {
    await writeJsonFile(mapPath, idMap);
    await log.logComplete('create-id-map', 'notes', {
      noteCount: Object.keys(idMap.notes).length,
      folderCount: Object.keys(idMap.folders).length,
      alreadyBase32: notes.filter((n) => n.isBase32).length,
    });
  }

  return idMap;
}

/**
 * Load an existing ID migration map
 */
export async function loadIdMapping(sdPath: string): Promise<IdMigrationMap | null> {
  const mapPath = path.join(sdPath, '.migration-id-map.json');
  return readJsonFile<IdMigrationMap>(mapPath);
}

/**
 * Get the new ID for an old ID
 */
export function getNewId(idMap: IdMigrationMap, oldId: string): string {
  // Check notes first
  const noteMapping = idMap.notes[oldId];
  if (noteMapping) {
    return noteMapping.newId;
  }

  // Check folders
  const folderMapping = idMap.folders[oldId];
  if (folderMapping) {
    return folderMapping.newId;
  }

  // Check direct mapping
  const directMapping = idMap.base64ToBase32[oldId];
  if (directMapping) {
    return directMapping;
  }

  // ID not in map - might already be Base32
  return oldId;
}

/**
 * Get the old ID for a new ID (reverse lookup)
 */
export function getOldId(idMap: IdMigrationMap, newId: string): string {
  return idMap.base32ToBase64[newId] ?? newId;
}

/**
 * Check if migration map exists for an SD
 */
export async function hasMigrationMap(sdPath: string): Promise<boolean> {
  const mapPath = path.join(sdPath, '.migration-id-map.json');
  try {
    await fs.access(mapPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete the migration map (for cleanup after successful migration)
 */
export async function deleteMigrationMap(sdPath: string): Promise<void> {
  const mapPath = path.join(sdPath, '.migration-id-map.json');
  try {
    await fs.unlink(mapPath);
  } catch {
    // Map might not exist
  }
}
