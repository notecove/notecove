/**
 * Move Media Files
 *
 * Moves legacy hash-based media files to new co-located attachment structure.
 * Legacy: {SD}/media/{hash}.{ext}
 * New:    {SD}/notes/{a}/{b}/{noteId}/attachments/{ordinal}.{ext}
 *         {SD}/notes/{a}/{b}/{noteId}/attachments/{ordinal}.meta.json
 *
 * This phase:
 * 1. Loads media hash mapping from .media-migration-map.json
 * 2. For each mapped media file:
 *    - Copies file to new co-located attachment directory
 *    - Creates metadata file with original filename
 *    - Verifies copy was successful
 *    - Deletes original file
 * 3. Orphaned files are left in place and reported
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import { getShardedPath } from '@notecove/shared';
import { MigrationLog } from './log';
import { loadMediaHashMapping } from './map-media-hash';
import { NodeFileSystemAdapter } from './node-fs-adapter';

/**
 * Result of moving media files
 */
export interface MoveMediaFilesResult {
  totalMediaFiles: number;
  mediaFilesMoved: number;
  mediaFilesFailed: number;
  mediaFilesSkipped: number; // Already moved or missing
  success: boolean;
  error?: string;
}

/**
 * Options for moving media files
 */
export interface MoveMediaFilesOptions {
  dryRun: boolean;
  verbose: boolean;
  onProgress?: (current: number, total: number, message?: string) => void;
}

/**
 * Media metadata stored in .meta.json files
 */
interface MediaMetadata {
  filename: string; // Original filename
  mimeType: string;
  size: number;
  created: number; // Unix timestamp in milliseconds
}

/**
 * MIME types for supported extensions
 */
const EXTENSION_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
};

/**
 * Move media files to new sharded structure
 */
export async function moveMediaFiles(
  sdPath: string,
  log: MigrationLog,
  options: MoveMediaFilesOptions
): Promise<MoveMediaFilesResult> {
  try {
    // Check if already completed (for resume)
    if (log.isCompleted('move-media-file', 'media')) {
      return {
        totalMediaFiles: 0,
        mediaFilesMoved: 0,
        mediaFilesFailed: 0,
        mediaFilesSkipped: 0,
        success: true,
      };
    }

    await log.logStart('move-media-file', 'media', { sdPath });

    const fsAdapter = new NodeFileSystemAdapter();
    const mediaPath = path.join(sdPath, 'media');

    // Load media hash mapping
    const mapping = await loadMediaHashMapping(sdPath);

    if (mapping.length === 0) {
      await log.logComplete('move-media-file', 'media', {
        message: 'No media files to move',
      });
      return {
        totalMediaFiles: 0,
        mediaFilesMoved: 0,
        mediaFilesFailed: 0,
        mediaFilesSkipped: 0,
        success: true,
      };
    }

    if (options.verbose) {
      console.log(`Found ${mapping.length} media files to move`);
    }

    let mediaFilesMoved = 0;
    let mediaFilesFailed = 0;
    let mediaFilesSkipped = 0;
    let current = 0;

    for (const entry of mapping) {
      current++;
      options.onProgress?.(
        current,
        mapping.length,
        `Moving ${entry.hash.substring(0, 8)}.${entry.ext}...`
      );

      const legacyPath = path.join(mediaPath, `${entry.hash}.${entry.ext}`);

      // Check if legacy file exists
      const legacyExists = await fsAdapter.exists(legacyPath);
      if (!legacyExists) {
        if (options.verbose) {
          console.warn(`Legacy media file not found: ${entry.hash}.${entry.ext}`);
        }
        mediaFilesSkipped++;
        continue;
      }

      // Construct new co-located attachment path
      const itemPath = getShardedPath(`notes`, entry.noteId);
      const itemDir = path.join(sdPath, itemPath.slice(0, -1)); // Remove trailing slash
      const newDir = path.join(itemDir, 'attachments'); // Co-located attachments directory
      const newFilePath = path.join(newDir, `${entry.ordinal}.${entry.ext}`);
      const metadataPath = path.join(newDir, `${entry.ordinal}.meta.json`);

      // Check if file already moved
      const newExists = await fsAdapter.exists(newFilePath);
      if (newExists) {
        if (options.verbose) {
          console.log(`Media file already moved: ${entry.hash}.${entry.ext}`);
        }
        mediaFilesSkipped++;
        continue;
      }

      if (options.dryRun) {
        mediaFilesMoved++;
        continue;
      }

      try {
        // Create target directory
        await fs.mkdir(newDir, { recursive: true });

        // Get file stats for metadata
        const stats = await fsAdapter.stat(legacyPath);

        // Copy file to new location
        await fs.copyFile(legacyPath, newFilePath);

        // Verify copy succeeded
        const copiedExists = await fsAdapter.exists(newFilePath);
        if (!copiedExists) {
          throw new Error('File copy verification failed');
        }

        const copiedStats = await fsAdapter.stat(newFilePath);
        if (copiedStats.size !== stats.size) {
          throw new Error(
            `File size mismatch after copy: expected ${stats.size}, got ${copiedStats.size}`
          );
        }

        // Create metadata file
        const metadata: MediaMetadata = {
          filename: entry.originalFilename || `${entry.hash}.${entry.ext}`,
          mimeType: EXTENSION_TO_MIME[entry.ext] || 'application/octet-stream',
          size: stats.size,
          created: Math.floor(stats.ctimeMs),
        };

        await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');

        // Delete original file (after successful copy and metadata creation)
        await fs.unlink(legacyPath);

        mediaFilesMoved++;

        // Log progress every 100 files
        if (mediaFilesMoved % 100 === 0) {
          await log.logComplete('move-media-file', `progress-${mediaFilesMoved}`, {
            mediaFilesMoved,
          });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await log.logFailed('move-media-file', `${entry.hash}.${entry.ext}`, errorMessage);
        mediaFilesFailed++;

        if (options.verbose) {
          console.error(`Failed to move media file ${entry.hash}.${entry.ext}: ${errorMessage}`);
        }
      }
    }

    await log.logComplete('move-media-file', 'media', {
      mediaFilesMoved,
      mediaFilesFailed,
      mediaFilesSkipped,
      totalMediaFiles: mapping.length,
    });

    return {
      totalMediaFiles: mapping.length,
      mediaFilesMoved,
      mediaFilesFailed,
      mediaFilesSkipped,
      success: mediaFilesFailed === 0,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await log.logFailed('move-media-file', 'media', errorMessage);
    return {
      totalMediaFiles: 0,
      mediaFilesMoved: 0,
      mediaFilesFailed: 0,
      mediaFilesSkipped: 0,
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Verify media files have been moved correctly
 */
export async function verifyMediaFileMove(sdPath: string): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const fsAdapter = new NodeFileSystemAdapter();
    const mediaPath = path.join(sdPath, 'media');

    // Load media hash mapping
    const mapping = await loadMediaHashMapping(sdPath);

    if (mapping.length === 0) {
      warnings.push('No media mapping found');
      return { valid: true, errors, warnings };
    }

    // Check that all mapped files exist in new location
    let checkedCount = 0;
    for (const entry of mapping) {
      const itemPath = getShardedPath(`notes`, entry.noteId);
      const itemDir = path.join(sdPath, itemPath.slice(0, -1));
      const newDir = path.join(itemDir, 'attachments');
      const newFilePath = path.join(newDir, `${entry.ordinal}.${entry.ext}`);
      const metadataPath = path.join(newDir, `${entry.ordinal}.meta.json`);

      // Check if new file exists
      const newExists = await fsAdapter.exists(newFilePath);
      if (!newExists) {
        errors.push(
          `Media file not found in new location: ${entry.noteId}/${entry.ordinal}.${entry.ext} (was ${entry.hash}.${entry.ext})`
        );
      }

      // Check if metadata exists
      const metaExists = await fsAdapter.exists(metadataPath);
      if (!metaExists) {
        warnings.push(`Metadata file missing: ${entry.noteId}/${entry.ordinal}.meta.json`);
      }

      // Check if old file still exists (shouldn't)
      const legacyPath = path.join(mediaPath, `${entry.hash}.${entry.ext}`);
      const legacyExists = await fsAdapter.exists(legacyPath);
      if (legacyExists) {
        warnings.push(
          `Legacy media file still exists: ${entry.hash}.${entry.ext} (should have been deleted)`
        );
      }

      checkedCount++;
      // Sample check (don't check all if there are many)
      if (checkedCount >= 100) {
        break;
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify media file move: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
