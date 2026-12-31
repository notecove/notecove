/**
 * ImageCleanupManager - Mark-and-sweep garbage collection for orphaned images
 *
 * Detects images that are no longer referenced by any note content and
 * optionally deletes them after a configurable grace period.
 *
 * @see plans/add-images/PLAN-PHASE-7.md
 */

import type { Database } from '@notecove/shared';
import {
  NoteDoc,
  NoteStorageManager,
  TaskStorageManager,
  ChannelDoc,
  ChannelStorageManager,
  SyncDirectoryStructure,
  getShardedPath,
  type NoteSyncStateDb,
  type TaskSyncStateDb,
  type ChatChannelSyncStateDb,
} from '@notecove/shared';
import { commentImageIds } from '@notecove/shared/comments';
import { chatMessageImageIds } from '@notecove/shared/chat';
import * as fsp from 'fs/promises';
import { getSdFileSystem } from './storage/sd-file-system';
import * as path from 'path';
import * as Y from 'yjs';

// loadNote/loadTask's full-disk-read path never touches this.db, so a stub that throws
// if ever called is safe — see NoteStorageManager.loadNote / TaskStorageManager.loadTask.
const unusedNoteSyncStateDb: NoteSyncStateDb = {
  getNoteSyncState: () => Promise.reject(new Error('not used by the full disk-read path')),
  upsertNoteSyncState: () => Promise.reject(new Error('not used by the full disk-read path')),
};

const unusedTaskSyncStateDb: TaskSyncStateDb = {
  getTaskSyncState: () => Promise.reject(new Error('not used by the full disk-read path')),
  upsertTaskSyncState: () => Promise.reject(new Error('not used by the full disk-read path')),
};

// loadChannel's full-disk-read path never touches this.db either - see
// ChannelStorageManager.loadChannel (the DB cache is only consulted via
// AppendLogManager.loadChannel/loadChannelFromCache, not called here).
const unusedChannelSyncStateDb: ChatChannelSyncStateDb = {
  getChatChannelSyncState: () => Promise.reject(new Error('not used by the full disk-read path')),
  upsertChatChannelSyncState: () =>
    Promise.reject(new Error('not used by the full disk-read path')),
};

/**
 * Information about an unreferenced image
 */
interface UnreferencedImage {
  imageId: string;
  sdId: string;
  sdName: string;
  sdPath: string;
  filename: string;
  filePath: string;
  sizeBytes: number;
  /** Unix timestamp when image was created */
  createdAt: number;
  /** True if image is older than grace period and safe to delete */
  safeToDelete: boolean;
  /** Age in days since image was created */
  ageDays: number;
}

/**
 * Statistics from a cleanup operation
 */
export interface CleanupStats {
  sdId: string;
  sdName: string;
  totalImages: number;
  referencedImages: number;
  orphanedImages: number;
  deletedImages: number;
  /** Images within grace period that were skipped */
  skippedImages: number;
  thumbnailsDeleted: number;
  bytesReclaimed: number;
  /** Images that would be deleted (dry run mode) */
  wouldDelete: string[];
  timestamp: number;
}

/**
 * Options for cleanup operation
 */
interface CleanupOptions {
  /** Number of days after which orphaned images can be deleted (default: 14) */
  gracePeriodDays: number;
  /** If true, don't actually delete anything, just report what would be deleted */
  dryRun: boolean;
}

/**
 * Extract all image references from a Y.XmlFragment
 *
 * Recursively traverses the XML tree to find all notecoveImage nodes
 * and extracts their imageId attributes.
 *
 * @param content The Y.XmlFragment to scan
 * @returns Array of imageIds found in the content
 */
export function extractImageReferencesFromXmlFragment(content: Y.XmlFragment): string[] {
  const imageIds: string[] = [];

  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    // Check if this element is an image node
    if (element instanceof Y.XmlElement) {
      const nodeName = element.nodeName;
      if (nodeName === 'notecoveImage') {
        const imageId = element.getAttribute('imageId') as string | null | undefined;
        if (imageId && typeof imageId === 'string') {
          imageIds.push(imageId);
        }
      }
    }

    // Recursively process children
    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(content);
  return imageIds;
}

/**
 * ImageCleanupManager handles mark-and-sweep garbage collection for images
 */
export class ImageCleanupManager {
  private db: Database;
  private thumbnailDir: string | null;

  constructor(db: Database, thumbnailDir?: string) {
    this.db = db;
    this.thumbnailDir = thumbnailDir ?? null;
  }

  /**
   * Check if the images table exists in the database
   * This is needed for backwards compatibility with older databases
   * that don't have the images table yet.
   */
  private async imagesTableExists(): Promise<boolean> {
    try {
      const result = await this.db.getAdapter().all<{
        name: string;
      }>(`SELECT name FROM sqlite_master WHERE type='table' AND name='images'`, []);
      return result.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Scan all notes in a sync directory and extract all referenced imageIds
   *
   * @param sdId Sync directory ID
   * @param sdPath Path to sync directory
   * @returns Set of all imageIds referenced in notes
   */
  private async collectReferencedImageIds(sdId: string, sdPath: string): Promise<Set<string>> {
    const referencedIds = new Set<string>();

    const fs = getSdFileSystem();
    const structure = new SyncDirectoryStructure(fs, { id: sdId, path: sdPath, label: sdId });
    const noteStorage = new NoteStorageManager(
      fs,
      unusedNoteSyncStateDb,
      'image-cleanup',
      'image-cleanup'
    );
    const taskStorage = new TaskStorageManager(
      fs,
      unusedTaskSyncStateDb,
      'image-cleanup',
      'image-cleanup'
    );
    const channelStorage = new ChannelStorageManager(
      fs,
      unusedChannelSyncStateDb,
      'image-cleanup',
      'image-cleanup'
    );

    const addReferencesFromDoc = (itemId: string, doc: Y.Doc): void => {
      const itemDoc = new NoteDoc(itemId, doc);
      for (const id of extractImageReferencesFromXmlFragment(itemDoc.content)) {
        referencedIds.add(id);
      }
      for (const thread of itemDoc.getCommentThreads()) {
        for (const id of commentImageIds(thread.contentJson)) referencedIds.add(id);
        for (const reply of itemDoc.getReplies(thread.id)) {
          for (const id of commentImageIds(reply.contentJson)) referencedIds.add(id);
        }
      }
      itemDoc.destroy();
    };

    // Get all notes for this SD (including soft-deleted ones)
    const notes = await this.db.getAdapter().all<{
      id: string;
    }>(
      `
      SELECT id
      FROM notes
      WHERE sd_id = ?
    `,
      [sdId]
    );

    for (const note of notes) {
      try {
        const { doc } = await noteStorage.loadNote(sdId, note.id, structure.getNotePaths(note.id));
        addReferencesFromDoc(note.id, doc);
      } catch (error) {
        console.error(`[ImageCleanupManager] Failed to scan note ${note.id}:`, error);
      }
    }

    // Get all tasks for this SD. Tasks store their content under tasks/, not notes/,
    // even though every task's id is also a row in the notes table (gh#103).
    const tasks = await this.db.getAdapter().all<{
      id: string;
    }>(
      `
      SELECT t.note_id AS id
      FROM tasks t
      JOIN notes n ON n.id = t.note_id
      WHERE n.sd_id = ?
    `,
      [sdId]
    );

    for (const task of tasks) {
      try {
        const { doc } = await taskStorage.loadTask(sdId, task.id, structure.getTaskPaths(task.id));
        addReferencesFromDoc(task.id, doc);
      } catch (error) {
        console.error(`[ImageCleanupManager] Failed to scan task ${task.id}:`, error);
      }
    }

    // Get all chat channels for this SD. The channel (not the individual message)
    // is the attachment-owning item, mirroring how comment images are owned by
    // their parent note/task — see ADR/architecture/rich-text-comments.md L28-33.
    // SyncDirectoryStructure has no public getChannelPaths, so the sharded path
    // is derived directly via getShardedPath, same as AppendLogManager does internally.
    const channels = await this.db.getAdapter().all<{
      id: string;
    }>(
      `
      SELECT id
      FROM chat_channels
      WHERE sd_id = ?
    `,
      [sdId]
    );

    for (const channel of channels) {
      try {
        const channelRoot = fs.joinPath(sdPath, getShardedPath('channels', channel.id));
        const channelPaths = {
          logs: fs.joinPath(channelRoot, 'logs'),
          snapshots: fs.joinPath(channelRoot, 'snapshots'),
        };
        const { doc } = await channelStorage.loadChannel(sdId, channel.id, channelPaths);
        const channelDoc = new ChannelDoc(channel.id, doc);
        for (const message of channelDoc.getMessages()) {
          for (const id of chatMessageImageIds(message.contentJson)) referencedIds.add(id);
          for (const reply of channelDoc.getReplies(message.id)) {
            for (const id of chatMessageImageIds(reply.contentJson)) referencedIds.add(id);
          }
        }
        channelDoc.destroy();
      } catch (error) {
        console.error(`[ImageCleanupManager] Failed to scan channel ${channel.id}:`, error);
      }
    }

    return referencedIds;
  }

  /**
   * Detect images that are not referenced by any note
   *
   * @param sdId Sync directory ID to scan
   * @param gracePeriodDays Number of days before an orphan is considered safe to delete (default: 14)
   * @returns Array of unreferenced images
   */
  async detectUnreferencedImages(sdId: string, gracePeriodDays = 14): Promise<UnreferencedImage[]> {
    // Check if images table exists (for backwards compatibility)
    if (!(await this.imagesTableExists())) {
      console.log('[ImageCleanupManager] Images table does not exist, skipping cleanup');
      return [];
    }

    // Get SD info
    const sd = await this.db.getAdapter().all<{
      id: string;
      name: string;
      path: string;
    }>('SELECT id, name, path FROM storage_dirs WHERE id = ?', [sdId]);

    if (sd.length === 0) {
      return [];
    }

    const sdInfo = sd[0];
    if (!sdInfo) {
      return [];
    }
    const unreferenced: UnreferencedImage[] = [];

    // Collect all referenced imageIds from notes
    const referencedIds = await this.collectReferencedImageIds(sdId, sdInfo.path);

    // Get all images in database for this SD
    const images = await this.db.getAdapter().all<{
      id: string;
      sd_id: string;
      filename: string;
      created: number;
    }>(
      `
      SELECT id, sd_id, filename, created
      FROM images
      WHERE sd_id = ?
    `,
      [sdId]
    );

    const gracePeriodMs = gracePeriodDays * 24 * 60 * 60 * 1000;
    const now = Date.now();

    for (const image of images) {
      // Skip if referenced
      if (referencedIds.has(image.id)) {
        continue;
      }

      // Calculate age
      const createdAt = image.created;
      const ageMs = now - createdAt;
      const ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
      const safeToDelete = ageMs > gracePeriodMs;

      // Get file info
      const filePath = path.join(sdInfo.path, 'media', image.filename);
      let sizeBytes = 0;

      try {
        const stat = await getSdFileSystem().stat(filePath);
        sizeBytes = stat.size;
      } catch {
        // File doesn't exist or can't be stat'd, leave size as 0
      }

      unreferenced.push({
        imageId: image.id,
        sdId: sdInfo.id,
        sdName: sdInfo.name,
        sdPath: sdInfo.path,
        filename: image.filename,
        filePath,
        sizeBytes,
        createdAt: image.created,
        safeToDelete,
        ageDays,
      });
    }

    return unreferenced;
  }

  /**
   * Clean up orphaned images
   *
   * @param sdId Sync directory ID
   * @param options Cleanup options
   * @returns Statistics about the cleanup operation
   */
  async cleanupOrphanedImages(
    sdId: string,
    options: CleanupOptions = { gracePeriodDays: 14, dryRun: false }
  ): Promise<CleanupStats> {
    const { gracePeriodDays, dryRun } = options;

    // Check if images table exists (for backwards compatibility)
    if (!(await this.imagesTableExists())) {
      console.log('[ImageCleanupManager] Images table does not exist, skipping cleanup');
      // Return empty stats for this SD
      return {
        sdId,
        sdName: 'unknown',
        totalImages: 0,
        referencedImages: 0,
        orphanedImages: 0,
        deletedImages: 0,
        skippedImages: 0,
        thumbnailsDeleted: 0,
        bytesReclaimed: 0,
        wouldDelete: [],
        timestamp: Date.now(),
      };
    }

    // Get SD info
    const sds = await this.db.getAdapter().all<{
      id: string;
      name: string;
      path: string;
    }>('SELECT id, name, path FROM storage_dirs WHERE id = ?', [sdId]);

    if (sds.length === 0) {
      throw new Error(`Storage directory ${sdId} not found`);
    }

    const sd = sds[0];
    if (!sd) {
      throw new Error(`Storage directory ${sdId} not found`);
    }

    // Get all images for this SD
    const allImages = await this.db.getAdapter().all<{
      id: string;
    }>('SELECT id FROM images WHERE sd_id = ?', [sdId]);

    // Detect unreferenced images
    const unreferenced = await this.detectUnreferencedImages(sdId, gracePeriodDays);

    // Collect referenced image IDs for stats
    const referencedIds = await this.collectReferencedImageIds(sdId, sd.path);

    const stats: CleanupStats = {
      sdId: sd.id,
      sdName: sd.name,
      totalImages: allImages.length,
      referencedImages: referencedIds.size,
      orphanedImages: unreferenced.length,
      deletedImages: 0,
      skippedImages: 0,
      thumbnailsDeleted: 0,
      bytesReclaimed: 0,
      wouldDelete: [],
      timestamp: Date.now(),
    };

    for (const image of unreferenced) {
      if (image.safeToDelete) {
        if (dryRun) {
          // Just record what would be deleted
          stats.wouldDelete.push(image.imageId);
        } else {
          // Actually delete the image
          try {
            // Delete image file
            try {
              await getSdFileSystem().deleteFile(image.filePath);
              stats.bytesReclaimed += image.sizeBytes;
              console.log(
                `[ImageCleanupManager] Deleted orphaned image: sdId=${sdId}, imageId=${image.imageId}, age=${image.ageDays} days`
              );
            } catch {
              // File doesn't exist, already cleaned up
            }

            // Delete thumbnail if exists
            if (this.thumbnailDir) {
              const thumbPath = path.join(this.thumbnailDir, sdId, `${image.imageId}.jpg`);
              try {
                await fsp.unlink(thumbPath);
                stats.thumbnailsDeleted++;
                console.log(`[ImageCleanupManager] Deleted orphaned thumbnail: ${thumbPath}`);
              } catch {
                // Thumbnail doesn't exist, skip
              }
            }

            // Delete from database
            await this.db
              .getAdapter()
              .exec('DELETE FROM images WHERE id = ? AND sd_id = ?', [image.imageId, sdId]);

            stats.deletedImages++;
          } catch (error) {
            console.error(`[ImageCleanupManager] Failed to delete ${image.imageId}:`, error);
          }
        }
      } else {
        // Within grace period, skip
        stats.skippedImages++;
      }
    }

    return stats;
  }

  /**
   * Run cleanup on all sync directories
   *
   * @param options Cleanup options
   * @returns Array of cleanup stats, one per SD
   */
  async cleanupAllSyncDirectories(
    options: CleanupOptions = { gracePeriodDays: 14, dryRun: false }
  ): Promise<CleanupStats[]> {
    const sds = await this.db.getAdapter().all<{ id: string }>('SELECT id FROM storage_dirs');

    const results: CleanupStats[] = [];

    for (const sd of sds) {
      try {
        const stats = await this.cleanupOrphanedImages(sd.id, options);
        results.push(stats);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorStack = error instanceof Error ? error.stack : '';
        console.error(
          `[ImageCleanupManager] Failed to cleanup SD ${sd.id}: ${errorMessage}`,
          errorStack
        );
      }
    }

    return results;
  }
}
