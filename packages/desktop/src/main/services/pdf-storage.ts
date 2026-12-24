/**
 * PDF Storage Service
 *
 * Handles PDF attachment storage for notes and tasks.
 * Extracts PDF metadata (page count, title, author) and stores files in co-located attachments directory.
 *
 * Storage structure:
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.pdf
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.pdf
 * - Metadata: {attachmentId}.meta.json
 *
 * @see plans/task-attachments/PLAN.md Phase 2.1
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { PDFDocument } from 'pdf-lib';
import { pdfToPng } from 'pdf-to-png-converter';
import type { Database } from '@notecove/shared';
import {
  MediaStorage,
  SyncDirectoryStructure,
  type MediaItemType,
  type ActivityLogger,
  type MediaMetadata,
} from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { generateBase32Id } from '@notecove/shared';

/**
 * Result of storing a PDF attachment
 */
export interface StorePDFResult {
  attachmentId: string;
  filename: string;
  metadataFilename: string;
  pageCount: number | null;
  pdfTitle: string | null;
  pdfAuthor: string | null;
}

/**
 * Options for storing a PDF
 */
interface StorePDFOptions {
  /** Item type ('note' or 'task') */
  itemType: MediaItemType;
  /** Note or task ID */
  itemId: string;
  /** Storage directory ID */
  sdId: string;
  /** Path to PDF file on disk */
  filePath: string;
  /** Optional specific attachment ID (generates base32 if not provided) */
  attachmentId?: string;
}

/**
 * PDF Storage Service
 * Handles PDF file storage and metadata extraction
 */
export class PDFStorageService {
  constructor(
    private readonly database: Database,
    private readonly getActivityLogger?: (sdId: string) => ActivityLogger | undefined
  ) {}

  /**
   * Extract PDF metadata from a file
   * @param filePath Path to PDF file
   * @returns PDF metadata (page count, title, author)
   */
  async extractPDFMetadata(
    filePath: string
  ): Promise<{ pageCount: number; title: string | null; author: string | null }> {
    try {
      // eslint-disable-next-line no-restricted-syntax -- user-selected source file / thumbnail temp output (plain)
      const pdfBytes = await fs.readFile(filePath);
      const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });

      const pageCount = pdfDoc.getPageCount();

      // Extract metadata from PDF info dictionary
      const title = pdfDoc.getTitle() || null;
      const author = pdfDoc.getAuthor() || null;

      return { pageCount, title, author };
    } catch (error) {
      console.error('[PDF Storage] Failed to extract PDF metadata:', error);
      // Return minimal metadata on error
      return { pageCount: 0, title: null, author: null };
    }
  }

  /**
   * Generate thumbnail for a PDF file
   * Generates a PNG thumbnail from the first page of the PDF
   * @param pdfPath Path to PDF file
   * @param outputPath Path where thumbnail should be saved
   * @returns True if successful, false otherwise
   */
  async generateThumbnail(pdfPath: string, outputPath: string): Promise<boolean> {
    try {
      // Convert first page to PNG
      const pngPages = await pdfToPng(pdfPath, {
        outputFolder: path.dirname(outputPath),
        pagesToProcess: [1], // Only first page
        verbosityLevel: 0,
        disableFontFace: true, // Faster rendering
      });

      if (pngPages && pngPages.length > 0 && pngPages[0]) {
        const thumbnailData = pngPages[0].content;

        if (thumbnailData) {
          // Write thumbnail to output path
          // eslint-disable-next-line no-restricted-syntax -- user-selected source file / thumbnail temp output (plain)
          await fs.writeFile(outputPath, thumbnailData);

          console.log(`[PDF Storage] Generated thumbnail: ${outputPath}`);
          return true;
        }
      }

      console.warn(`[PDF Storage] No thumbnail generated for: ${pdfPath}`);
      return false;
    } catch (error) {
      console.error('[PDF Storage] Failed to generate PDF thumbnail:', error);
      return false;
    }
  }

  /**
   * Store a PDF attachment
   * @param options Storage options
   * @returns Storage result with attachment ID and metadata
   */
  async storePDF(options: StorePDFOptions): Promise<StorePDFResult> {
    const { itemType, itemId, sdId, filePath, attachmentId } = options;

    // Get storage directory
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Extract PDF metadata
    const pdfMetadata = await this.extractPDFMetadata(filePath);

    // Read PDF file data
    // eslint-disable-next-line no-restricted-syntax -- user-selected source file / thumbnail temp output (plain)
    const data = await fs.readFile(filePath);

    // Get original filename from path
    const originalFilename = filePath.split('/').pop() || 'document.pdf';

    // Create MediaStorage instance
    const fsAdapter = getSdFileSystem();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    // Generate attachment ID if not provided
    const actualAttachmentId = attachmentId ?? generateBase32Id();

    // Save PDF file and metadata
    const saveResult = await mediaStorage.saveMedia(
      itemType,
      itemId,
      new Uint8Array(data),
      'application/pdf',
      originalFilename,
      actualAttachmentId
    );

    // Read the metadata file that was just written
    const metadataPath = mediaStorage.getMediaMetadataPath(itemType, itemId, actualAttachmentId);
    const metadataJson = new TextDecoder().decode(await fsAdapter.readFile(metadataPath));
    const metadata = JSON.parse(metadataJson) as MediaMetadata;

    // Extend metadata with PDF-specific fields
    const extendedMetadata: MediaMetadata = {
      ...metadata,
      pageCount: pdfMetadata.pageCount,
      ...(pdfMetadata.title && { pdfTitle: pdfMetadata.title }),
      ...(pdfMetadata.author && { pdfAuthor: pdfMetadata.author }),
    };

    // Write extended metadata back to file
    await fsAdapter.writeFile(
      metadataPath,
      new TextEncoder().encode(JSON.stringify(extendedMetadata, null, 2))
    );

    // Insert/update in database
    await this.database.upsertAttachment({
      id: actualAttachmentId,
      sdId,
      itemId,
      filename: originalFilename,
      mimeType: 'application/pdf',
      type: 'pdf',
      size: data.length,
      created: metadata.created,
      deletedAt: null,
      width: null,
      height: null,
      pageCount: pdfMetadata.pageCount,
      pdfTitle: pdfMetadata.title,
      pdfAuthor: pdfMetadata.author,
      duration: null,
      codec: null,
    });

    // Write activity log entry for cross-instance sync
    if (this.getActivityLogger) {
      const logger = this.getActivityLogger(sdId);
      if (logger) {
        const activityType = itemType === 'note' ? 'media-note' : 'media-task';
        await logger.recordMediaActivity(activityType, itemId, actualAttachmentId);
      }
    }

    // Generate thumbnail asynchronously (non-blocking)
    const itemPath = mediaStorage.getItemMediaPath(itemType, itemId);
    const thumbnailPath = path.join(itemPath, `${actualAttachmentId}_thumb.jpg`);
    this.generateThumbnail(filePath, thumbnailPath).catch((error) => {
      console.error(`[PDF Storage] Thumbnail generation failed for ${actualAttachmentId}:`, error);
    });

    console.log(
      `[PDF Storage] Stored PDF for ${itemType}: ${itemId}/${actualAttachmentId} (${pdfMetadata.pageCount} pages)`
    );

    return {
      attachmentId: actualAttachmentId,
      filename: originalFilename,
      metadataFilename: saveResult.metadataFilename,
      pageCount: pdfMetadata.pageCount,
      pdfTitle: pdfMetadata.title,
      pdfAuthor: pdfMetadata.author,
    };
  }

  /**
   * Delete a PDF attachment
   * Marks the attachment as deleted in the database (soft delete)
   * @param attachmentId Attachment ID to delete
   */
  async deletePDF(attachmentId: string): Promise<void> {
    await this.database.markAttachmentDeleted(attachmentId);
    console.log(`[PDF Storage] Marked PDF as deleted: ${attachmentId}`);
  }

  /**
   * Permanently delete a PDF attachment
   * Removes from both filesystem and database
   * @param itemType Item type ('note' or 'task')
   * @param itemId Note or task ID
   * @param sdId Storage directory ID
   * @param attachmentId Attachment ID to delete
   */
  async permanentlyDeletePDF(
    itemType: MediaItemType,
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<void> {
    // Get storage directory
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create MediaStorage instance
    const fsAdapter = getSdFileSystem();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);

    // Delete from filesystem
    await mediaStorage.deleteMedia(itemType, itemId, attachmentId, 'application/pdf');

    // Delete from database
    await this.database.deleteAttachment(attachmentId);

    console.log(`[PDF Storage] Permanently deleted PDF: ${attachmentId}`);
  }
}
