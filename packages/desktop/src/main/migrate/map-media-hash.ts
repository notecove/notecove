/**
 * Media Hash Mapping
 *
 * Builds a mapping from legacy hash-based media files to new ordinal-based media files.
 * Legacy format: {SD}/media/{hash}.{ext}
 * New format: {SD}/media/notes/{a}/{b}/{noteId}/{ordinal}.{ext}
 *
 * This phase:
 * 1. Scans all media files in {SD}/media/
 * 2. Reads all note content to find media references
 * 3. Assigns ordinals to each media file within its note
 * 4. Creates a mapping for use in the move phase
 */

import type { FileSystemAdapter } from '@notecove/shared';
import * as path from 'path';
import * as fs from 'fs/promises';
import * as Y from 'yjs';
import { NoteDoc, LogReader } from '@notecove/shared';
import type { IdMigrationMap, MediaHashMapping } from './types';
import { MigrationLog } from './log';
import { getSdFileSystem } from '../storage/sd-file-system';

/**
 * Result of building media hash mapping
 */
export interface MapMediaHashResult {
  totalMediaFiles: number;
  mediaFilesMapped: number;
  orphanedMediaFiles: number;
  success: boolean;
  error?: string;
}

/**
 * Options for mapping media hashes
 */
export interface MapMediaHashOptions {
  dryRun: boolean;
  verbose: boolean;
  profileId: string | null;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Media file info from filesystem scan
 */
interface MediaFileInfo {
  hash: string;
  ext: string;
  fullPath: string;
  size: number;
}

/**
 * Media reference found in note content
 */
interface MediaReference {
  hash: string;
  ext: string;
  noteId: string;
}

/**
 * Build media hash mapping
 */
export async function buildMediaHashMapping(
  sdPath: string,
  idMap: IdMigrationMap,
  log: MigrationLog,
  options: MapMediaHashOptions
): Promise<MapMediaHashResult> {
  try {
    const fsAdapter = getSdFileSystem();
    const mediaPath = path.join(sdPath, 'media');

    // Check if already completed (for resume)
    if (log.isCompleted('map-media-hash', 'media')) {
      const existingMapping = await loadMediaHashMapping(sdPath);

      // Re-scan media directory to get accurate total count
      let totalCount = 0;
      const mediaExists = await fsAdapter.exists(mediaPath);
      if (mediaExists) {
        const mediaFiles = await scanMediaFiles(mediaPath, fsAdapter);
        totalCount = mediaFiles.length;
      }

      return {
        totalMediaFiles: totalCount,
        mediaFilesMapped: existingMapping.length,
        orphanedMediaFiles: totalCount - existingMapping.length,
        success: true,
      };
    }

    await log.logStart('map-media-hash', 'media', { sdPath });

    // Check if media directory exists
    const mediaExists = await fsAdapter.exists(mediaPath);
    if (!mediaExists) {
      await log.logComplete('map-media-hash', 'media', {
        message: 'No media directory found, skipping media migration',
      });
      return {
        totalMediaFiles: 0,
        mediaFilesMapped: 0,
        orphanedMediaFiles: 0,
        success: true,
      };
    }

    // Step 1: Scan all media files in {SD}/media/
    const mediaFiles = await scanMediaFiles(mediaPath, fsAdapter);

    if (mediaFiles.length === 0) {
      await log.logComplete('map-media-hash', 'media', {
        message: 'No media files found',
      });
      return {
        totalMediaFiles: 0,
        mediaFilesMapped: 0,
        orphanedMediaFiles: 0,
        success: true,
      };
    }

    if (options.verbose) {
      console.log(`Found ${mediaFiles.length} media files`);
    }

    // Step 2: Read all notes and find media references
    const mediaReferences = await findMediaReferences(sdPath, idMap, options, fsAdapter);

    if (options.verbose) {
      console.log(`Found ${mediaReferences.length} media references in notes`);
    }

    // Step 3: Build mapping from hash → {noteId, ordinal}
    const mapping = buildMapping(mediaFiles, mediaReferences);

    if (options.verbose) {
      console.log(`Mapped ${mapping.length} media files`);
      const orphaned = mediaFiles.length - mapping.length;
      if (orphaned > 0) {
        console.log(`Found ${orphaned} orphaned media files`);
      }
    }

    // Step 4: Save mapping to file
    if (!options.dryRun) {
      await saveMediaHashMapping(sdPath, mapping);
    }

    await log.logComplete('map-media-hash', 'media', {
      totalMediaFiles: mediaFiles.length,
      mediaFilesMapped: mapping.length,
      orphanedMediaFiles: mediaFiles.length - mapping.length,
    });

    return {
      totalMediaFiles: mediaFiles.length,
      mediaFilesMapped: mapping.length,
      orphanedMediaFiles: mediaFiles.length - mapping.length,
      success: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('map-media-hash', 'media', errorMessage);
    return {
      totalMediaFiles: 0,
      mediaFilesMapped: 0,
      orphanedMediaFiles: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Scan media directory for all media files
 */
async function scanMediaFiles(mediaPath: string, fs: FileSystemAdapter): Promise<MediaFileInfo[]> {
  const mediaFiles: MediaFileInfo[] = [];
  const supportedExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'heif'];

  const entries = await fs.listFiles(mediaPath);

  for (const entry of entries) {
    // Skip subdirectories (notes/, tasks/) - these are new format
    if (entry === 'notes' || entry === 'tasks') {
      continue;
    }

    const fullPath = path.join(mediaPath, entry);
    const stat = await fs.stat(fullPath);

    // Skip directories
    if (stat.isDirectory) {
      continue;
    }

    // Parse filename: {hash}.{ext}
    const parts = entry.split('.');
    if (parts.length < 2) {
      continue;
    }

    const ext = parts[parts.length - 1]!;
    const hash = parts.slice(0, -1).join('.');

    // Check if extension is supported
    if (!supportedExtensions.includes(ext.toLowerCase())) {
      continue;
    }

    mediaFiles.push({
      hash,
      ext: ext.toLowerCase(),
      fullPath,
      size: stat.size,
    });
  }

  return mediaFiles;
}

/**
 * Find all media references in note content
 */
async function findMediaReferences(
  sdPath: string,
  idMap: IdMigrationMap,
  options: MapMediaHashOptions,
  fsAdapter: FileSystemAdapter
): Promise<MediaReference[]> {
  const references: MediaReference[] = [];
  const notesPath = path.join(sdPath, 'notes');
  const noteEntries = Object.values(idMap.notes);

  let current = 0;

  for (const noteMapping of noteEntries) {
    current++;
    const noteId = noteMapping.newId; // Use Base32 ID
    options.onProgress?.(current, noteEntries.length, `Scanning note ${noteId.substring(0, 8)}...`);

    // Find note directory (flat or sharded)
    const notePath = await findNoteDirectory(notesPath, noteId, fsAdapter);
    if (!notePath) {
      continue;
    }

    const logsPath = path.join(notePath, 'logs');

    // Check if logs directory exists
    const logsExist = await fsAdapter.exists(logsPath);
    if (!logsExist) {
      continue;
    }

    // Load the note CRDT to get content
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

    // Get note content
    const content = noteDoc.getContentText();

    // Find media references in content
    // Markdown image syntax: ![alt](hash.ext) or ![](hash.ext)
    const imageRegex = /!\[.*?\]\(([^)]+)\)/g;
    let match;

    while ((match = imageRegex.exec(content)) !== null) {
      const ref = match[1];
      if (!ref) {
        continue;
      }

      // Parse reference: should be hash.ext
      const parts = ref.split('.');
      if (parts.length < 2) {
        continue;
      }

      const ext = parts[parts.length - 1]!;
      const hash = parts.slice(0, -1).join('.');

      references.push({
        hash,
        ext: ext.toLowerCase(),
        noteId,
      });
    }
  }

  return references;
}

/**
 * Build mapping from media files and references
 */
function buildMapping(
  mediaFiles: MediaFileInfo[],
  references: MediaReference[]
): MediaHashMapping[] {
  const mapping: MediaHashMapping[] = [];

  // Group references by note ID
  const refsByNote = new Map<string, MediaReference[]>();
  for (const ref of references) {
    const key = ref.noteId;
    if (!refsByNote.has(key)) {
      refsByNote.set(key, []);
    }
    refsByNote.get(key)!.push(ref);
  }

  // Assign ordinals within each note
  for (const [noteId, noteRefs] of refsByNote.entries()) {
    // Deduplicate references within the note
    const uniqueRefs = new Map<string, MediaReference>();
    for (const ref of noteRefs) {
      const key = `${ref.hash}.${ref.ext}`;
      if (!uniqueRefs.has(key)) {
        uniqueRefs.set(key, ref);
      }
    }

    // Sort by hash to ensure consistent ordering
    const sortedRefs = Array.from(uniqueRefs.values()).sort((a, b) => a.hash.localeCompare(b.hash));

    // Assign ordinals
    let ordinal = 0;
    for (const ref of sortedRefs) {
      // Check if this media file exists
      const mediaFile = mediaFiles.find((f) => f.hash === ref.hash && f.ext === ref.ext);
      if (!mediaFile) {
        continue;
      }

      mapping.push({
        hash: ref.hash,
        ext: ref.ext,
        noteId,
        ordinal,
        originalFilename: `${ref.hash}.${ref.ext}`,
      });

      ordinal++;
    }
  }

  return mapping;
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
 * Save media hash mapping to file
 */
async function saveMediaHashMapping(sdPath: string, mapping: MediaHashMapping[]): Promise<void> {
  const mappingPath = path.join(sdPath, '.media-migration-map.json');
  await fs.writeFile(mappingPath, JSON.stringify(mapping, null, 2), 'utf8');
}

/**
 * Load media hash mapping from file
 */
export async function loadMediaHashMapping(sdPath: string): Promise<MediaHashMapping[]> {
  const mappingPath = path.join(sdPath, '.media-migration-map.json');

  try {
    const content = await fs.readFile(mappingPath, 'utf8');
    return JSON.parse(content) as MediaHashMapping[];
  } catch {
    // File doesn't exist or can't be read
    return [];
  }
}

/**
 * Verify media hash mapping exists and is valid
 */
export async function verifyMediaHashMapping(sdPath: string): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const mapping = await loadMediaHashMapping(sdPath);

    if (mapping.length === 0) {
      warnings.push('Media hash mapping is empty');
    }

    // Check for duplicate hash+ext combinations
    const seen = new Set<string>();
    for (const entry of mapping) {
      const key = `${entry.hash}.${entry.ext}`;
      if (seen.has(key)) {
        errors.push(`Duplicate media file in mapping: ${key}`);
      }
      seen.add(key);
    }

    // Check that ordinals are sequential within each note
    const ordinalsByNote = new Map<string, number[]>();
    for (const entry of mapping) {
      if (!ordinalsByNote.has(entry.noteId)) {
        ordinalsByNote.set(entry.noteId, []);
      }
      ordinalsByNote.get(entry.noteId)!.push(entry.ordinal);
    }

    for (const [noteId, ordinals] of ordinalsByNote.entries()) {
      const sorted = [...ordinals].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        if (sorted[i] !== i) {
          errors.push(`Non-sequential ordinals in note ${noteId}: ${sorted.join(', ')}`);
          break;
        }
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify media hash mapping: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
