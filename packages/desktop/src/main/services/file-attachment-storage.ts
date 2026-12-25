/**
 * File Attachment Storage Service
 *
 * Handles generic file attachment storage for notes and tasks.
 * Supports any file type not covered by specialised storage services,
 * except for blocked executable/script types.
 *
 * Storage structure:
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.{ext}
 * - Metadata: {attachmentId}.meta.json
 *
 * @see plans/file-attachments/PLAN.md Phase 2
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { Database } from '@notecove/shared';
import {
  MediaStorage,
  SyncDirectoryStructure,
  isBlockedExtension,
  type MediaItemType,
  type ActivityLogger,
  type MediaMetadata,
} from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { generateBase32Id } from '@notecove/shared';

/**
 * Result of storing a file attachment
 */
export interface StoreFileResult {
  attachmentId: string;
  filename: string;
  metadataFilename: string;
  mimeType: string;
  size: number;
}

/**
 * Options for storing a file attachment
 */
interface StoreFileOptions {
  /** Item type ('note' or 'task') */
  itemType: MediaItemType;
  /** Note or task ID */
  itemId: string;
  /** Storage directory ID */
  sdId: string;
  /** Path to file on disk */
  filePath: string;
  /** MIME type of the file */
  mimeType: string;
  /** Optional specific attachment ID (generates base32 if not provided) */
  attachmentId?: string;
}

/**
 * File Attachment Storage Service
 * Handles generic file storage and metadata
 */
export class FileAttachmentStorage {
  constructor(
    private readonly database: Database,
    private readonly getActivityLogger?: (sdId: string) => ActivityLogger | undefined
  ) {}

  /**
   * Store a file attachment
   * @param options Storage options
   * @returns Storage result with attachment ID and metadata
   */
  async storeFile(options: StoreFileOptions): Promise<StoreFileResult> {
    const {
      itemType,
      itemId,
      sdId,
      filePath,
      mimeType,
      attachmentId: providedAttachmentId,
    } = options;

    // Get storage directory (validates sdId first)
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Reject blocked file extensions (executables, scripts, etc.)
    const ext = path.extname(filePath).toLowerCase();
    if (isBlockedExtension(ext)) {
      throw new Error(`Blocked file type: ${ext}`);
    }

    const originalFilename = path.basename(filePath);
    const attachmentId = providedAttachmentId ?? generateBase32Id();

    const fsAdapter = getSdFileSystem();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    // Read file data
    // eslint-disable-next-line no-restricted-syntax -- user-selected source file (plain)
    const data = await fs.readFile(filePath);

    // Compute the attachments directory using the metadata path helper
    // (MediaStorage.saveMedia rejects unknown MIME types, so we write directly)
    const metadataPath = mediaStorage.getMediaMetadataPath(itemType, itemId, attachmentId);
    const attachmentsDir = path.dirname(metadataPath);
    await fsAdapter.mkdir(attachmentsDir);

    // Preserve the original file extension (e.g. ".docx", ".zip", ".txt")
    const fileExt = ext.slice(1) || 'bin'; // strip leading dot; default to "bin"
    const destFilename = `${attachmentId}.${fileExt}`;
    const destPath = path.join(attachmentsDir, destFilename);
    console.log('[File Storage] Storing file:', {
      itemType,
      itemId,
      attachmentId,
      destPath,
      originalFilename,
    });
    // `data` was read from the user's (plain) source file; the destination is inside the SD
    await fsAdapter.writeFile(destPath, data);

    // Write metadata sidecar
    const now = Date.now();
    const metadata: MediaMetadata = {
      filename: originalFilename,
      mimeType,
      size: data.length,
      created: now,
    };
    const metadataFilename = `${attachmentId}.meta.json`;
    await fsAdapter.writeFile(metadataPath, new TextEncoder().encode(JSON.stringify(metadata)));

    // Upsert into database
    await this.database.upsertAttachment({
      id: attachmentId,
      sdId,
      itemId,
      filename: originalFilename,
      mimeType,
      type: 'file',
      size: data.length,
      created: metadata.created,
      deletedAt: null,
      width: null,
      height: null,
      pageCount: null,
      pdfTitle: null,
      pdfAuthor: null,
      duration: null,
      codec: null,
    });

    // Write activity log entry for cross-instance sync
    if (this.getActivityLogger) {
      const logger = this.getActivityLogger(sdId);
      if (logger) {
        const activityType =
          itemType === 'note' ? 'media-note' : itemType === 'task' ? 'media-task' : 'media-channel';
        await logger.recordMediaActivity(activityType, itemId, attachmentId);
      }
    }

    console.log(
      `[File Storage] Stored file for ${itemType}: ${itemId}/${attachmentId} (${data.length} bytes)`
    );

    return {
      attachmentId,
      filename: originalFilename,
      metadataFilename,
      mimeType,
      size: data.length,
    };
  }

  /**
   * Delete a file attachment (soft delete)
   * @param attachmentId Attachment ID
   */
  async deleteFile(attachmentId: string): Promise<void> {
    await this.database.markAttachmentDeleted(attachmentId);
    console.log(`[File Storage] Marked file as deleted: ${attachmentId}`);
  }

  /**
   * Permanently delete a file attachment
   * Removes from both filesystem and database
   * @param itemType Item type ('note' or 'task')
   * @param itemId Note or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID to delete
   */
  async permanentlyDeleteFile(
    itemType: MediaItemType,
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<void> {
    const attachment = await this.database.getAttachment(attachmentId);
    if (!attachment) {
      console.warn(`[File Storage] Attachment not found, skipping delete: ${attachmentId}`);
      return;
    }

    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    const fsAdapter = getSdFileSystem();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    // Derive extension from filename (not MIME type, since file attachments have arbitrary types)
    const fileExt = attachment.filename.includes('.')
      ? attachment.filename.split('.').pop()!
      : 'bin';

    // Delete the file using its original extension
    const metadataPath = mediaStorage.getMediaMetadataPath(itemType, itemId, attachmentId);
    const attachmentsDir = path.dirname(metadataPath);
    const filePath = path.join(attachmentsDir, `${attachmentId}.${fileExt}`);

    try {
      await getSdFileSystem().deleteFile(filePath);
    } catch {
      // Ignore errors if file doesn't exist
    }

    try {
      await getSdFileSystem().deleteFile(metadataPath);
    } catch {
      // Ignore errors if metadata doesn't exist
    }

    await this.database.deleteAttachment(attachmentId);
    console.log(`[File Storage] Permanently deleted file: ${attachmentId}`);
  }
}
