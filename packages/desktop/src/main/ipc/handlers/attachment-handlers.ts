/**
 * Attachment Handlers (Ordinal-Based System)
 *
 * IPC handlers for ordinal-based attachment operations within note/task directories.
 * This is the new storage format (v2) where attachments are co-located with their parent items.
 *
 * Location: {SD}/notes/{first}/{second}/{noteId}/attachments/{ordinal}.{ext}
 *           {SD}/tasks/{first}/{second}/{taskId}/attachments/{ordinal}.{ext}
 *
 * See also:
 * - image-handlers.ts for legacy hash-based image system
 */

import { ipcMain, dialog, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { HandlerContext } from './types';
import {
  ImageStorage,
  MediaStorage,
  SyncDirectoryStructure,
  EXTENSION_TO_MIME_TYPE,
  type AttachmentMetadata,
  type AttachmentInfo,
  type AttachmentItemType,
  type ActivityLogger,
  type MediaMetadata,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { PDFStorageService, type StorePDFResult } from '../../services/pdf-storage';
import type { OcrQueueItem } from '../../services/ocr-queue';
import { getOcrSidecarPath } from '../../services/ocr-sidecar';
import { VideoStorageService, type StoreVideoResult } from '../../services/video-storage';
import {
  FileAttachmentStorage,
  type StoreFileResult,
} from '../../services/file-attachment-storage';

/**
 * Register all attachment IPC handlers
 */
export function registerAttachmentHandlers(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
): void {
  // Legacy ordinal-based attachment handlers
  ipcMain.handle('attachment:save', handleAttachmentSave(ctx));
  ipcMain.handle('attachment:read', handleAttachmentRead(ctx));
  ipcMain.handle('attachment:readMetadata', handleAttachmentReadMetadata(ctx));
  ipcMain.handle('attachment:delete', handleAttachmentDelete(ctx));
  ipcMain.handle('attachment:list', handleAttachmentList(ctx));
  ipcMain.handle('attachment:exists', handleAttachmentExists(ctx));

  // PDF attachment handlers (Phase 10)
  ipcMain.handle('attachment:addPdf', handleAddPdf(ctx, getActivityLogger));
  ipcMain.handle('attachment:pickAndAddPdf', handlePickAndAddPdf(ctx, getActivityLogger));
  ipcMain.handle('attachment:getPdfPath', handleGetPdfPath(ctx));
  ipcMain.handle('attachment:getPdfData', handleGetPdfData(ctx));
  ipcMain.handle('attachment:exportPdf', handleExportPdf(ctx));
  ipcMain.handle('attachment:getThumbnailPath', handleGetThumbnailPath(ctx));
  ipcMain.handle('attachment:getThumbnailDataUrl', handleGetThumbnailDataUrl(ctx));
  ipcMain.handle('attachment:deletePdf', handleDeletePdf(ctx));

  // Video attachment handlers (Phase 10)
  ipcMain.handle('attachment:addVideo', handleAddVideo(ctx, getActivityLogger));
  ipcMain.handle('attachment:pickAndAddVideo', handlePickAndAddVideo(ctx, getActivityLogger));
  ipcMain.handle('attachment:getVideoPath', handleGetVideoPath(ctx));
  ipcMain.handle('attachment:exportVideo', handleExportVideo(ctx));
  ipcMain.handle('attachment:getVideoThumbnailDataUrl', handleGetVideoThumbnailDataUrl(ctx));
  ipcMain.handle('attachment:deleteVideo', handleDeleteVideo(ctx));

  // File attachment handlers
  ipcMain.handle('attachment:addFile', handleAddFile(ctx, getActivityLogger));
  ipcMain.handle('attachment:pickAndAddFile', handlePickAndAddFile(ctx, getActivityLogger));
  ipcMain.handle('attachment:getFilePath', handleGetFilePath(ctx));
  ipcMain.handle('attachment:exportFile', handleExportFile(ctx));
  ipcMain.handle('attachment:deleteFile', handleDeleteFile(ctx));

  // Utility handlers for E2E tests
  ipcMain.handle('attachment:getAttachment', handleGetAttachment(ctx));

  // DOI detection handlers
  ipcMain.handle('attachment:getPendingDois', handleGetPendingDois(ctx));
  ipcMain.handle('attachment:clearDois', handleClearDois(ctx));

  // Force re-OCR handler
  ipcMain.handle('attachment:forceReOcr', handleForceReOcr(ctx));

  // List all attachments for a note or task
  ipcMain.handle('attachment:listForNote', handleListNoteAttachments(ctx));
}

/**
 * Unregister all attachment IPC handlers
 */
export function unregisterAttachmentHandlers(): void {
  // Legacy ordinal-based attachment handlers
  ipcMain.removeHandler('attachment:save');
  ipcMain.removeHandler('attachment:read');
  ipcMain.removeHandler('attachment:readMetadata');
  ipcMain.removeHandler('attachment:delete');
  ipcMain.removeHandler('attachment:list');
  ipcMain.removeHandler('attachment:exists');

  // PDF attachment handlers (Phase 10)
  ipcMain.removeHandler('attachment:addPdf');
  ipcMain.removeHandler('attachment:pickAndAddPdf');
  ipcMain.removeHandler('attachment:getPdfPath');
  ipcMain.removeHandler('attachment:getPdfData');
  ipcMain.removeHandler('attachment:exportPdf');
  ipcMain.removeHandler('attachment:getThumbnailPath');
  ipcMain.removeHandler('attachment:getThumbnailDataUrl');
  ipcMain.removeHandler('attachment:deletePdf');

  // Video attachment handlers (Phase 10)
  ipcMain.removeHandler('attachment:addVideo');
  ipcMain.removeHandler('attachment:pickAndAddVideo');
  ipcMain.removeHandler('attachment:getVideoPath');
  ipcMain.removeHandler('attachment:exportVideo');
  ipcMain.removeHandler('attachment:getVideoThumbnailDataUrl');
  ipcMain.removeHandler('attachment:deleteVideo');

  // File attachment handlers
  ipcMain.removeHandler('attachment:addFile');
  ipcMain.removeHandler('attachment:pickAndAddFile');
  ipcMain.removeHandler('attachment:getFilePath');
  ipcMain.removeHandler('attachment:exportFile');
  ipcMain.removeHandler('attachment:deleteFile');

  // Utility handlers for E2E tests
  ipcMain.removeHandler('attachment:getAttachment');

  // DOI detection handlers
  ipcMain.removeHandler('attachment:getPendingDois');
  ipcMain.removeHandler('attachment:clearDois');

  // Force re-OCR handler
  ipcMain.removeHandler('attachment:forceReOcr');

  // List all attachments for a note or task
  ipcMain.removeHandler('attachment:listForNote');
}

// =============================================================================
// Attachment Handler Factories
// =============================================================================

/**
 * Save an attachment to a note or task
 */
function handleAttachmentSave(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string,
    ordinal: number,
    data: Uint8Array,
    metadata: AttachmentMetadata
  ): Promise<void> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Save the attachment
    await imageStorage.saveAttachment(itemType, itemId, ordinal, data, metadata);

    console.log('[Attachment] Saved attachment:', {
      itemType,
      itemId,
      ordinal,
      filename: metadata.filename,
      size: metadata.size,
    });
  };
}

/**
 * Read an attachment from a note or task
 */
function handleAttachmentRead(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string,
    ordinal: number,
    extension: string
  ): Promise<Uint8Array | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Read the attachment
    return await imageStorage.readAttachment(itemType, itemId, ordinal, extension);
  };
}

/**
 * Read attachment metadata
 */
function handleAttachmentReadMetadata(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string,
    ordinal: number
  ): Promise<AttachmentMetadata | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Read the metadata
    return await imageStorage.readAttachmentMetadata(itemType, itemId, ordinal);
  };
}

/**
 * Delete an attachment from a note or task
 */
function handleAttachmentDelete(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string,
    ordinal: number,
    extension: string
  ): Promise<void> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Delete the attachment
    await imageStorage.deleteAttachment(itemType, itemId, ordinal, extension);

    console.log('[Attachment] Deleted attachment:', {
      itemType,
      itemId,
      ordinal,
      extension,
    });
  };
}

/**
 * List all attachments for a note or task
 */
function handleAttachmentList(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string
  ): Promise<AttachmentInfo[]> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // List attachments
    return await imageStorage.listAttachments(itemType, itemId);
  };
}

/**
 * Check if an attachment exists
 */
function handleAttachmentExists(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: AttachmentItemType,
    itemId: string,
    sdId: string,
    ordinal: number,
    extension: string
  ): Promise<boolean> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      return false;
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Check if attachment exists
    return await imageStorage.attachmentExists(itemType, itemId, ordinal, extension);
  };
}

// =============================================================================
// PDF Attachment Handler Factories (Phase 10)
// =============================================================================

/**
 * Build an OcrQueueItem for a freshly stored PDF attachment.
 * Returns null if the SD is not found (should not happen in normal operation).
 */
async function buildOcrQueueItem(
  database: HandlerContext['database'],
  itemType: 'note' | 'task',
  itemId: string,
  sdId: string,
  attachmentId: string
): Promise<OcrQueueItem | null> {
  const sd = await database.getStorageDir(sdId);
  if (!sd) return null;
  const fsAdapter = new NodeFileSystemAdapter();
  const sdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: sdId,
    path: sd.path,
    label: sd.name,
  });
  const mediaStorage = new MediaStorage(fsAdapter, sdStructure);
  const attachmentsDir = mediaStorage.getItemMediaPath(itemType, itemId);
  return { attachmentId, sdId, noteId: itemId, itemType, attachmentsDir };
}

/**
 * Add a PDF attachment to a note or task
 */
function handleAddPdf(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    filePath: string
  ): Promise<StorePDFResult> => {
    const { database } = ctx;
    const pdfService = new PDFStorageService(database, getActivityLogger);

    const result = await pdfService.storePDF({
      itemType,
      itemId,
      sdId,
      filePath,
    });

    console.log('[PDF] Added PDF attachment:', {
      itemType,
      itemId,
      attachmentId: result.attachmentId,
      pageCount: result.pageCount,
    });

    // Enqueue OCR for note-attached PDFs (Wave 1: notes only)
    if (itemType === 'note' && ctx.ocrQueue) {
      const queueItem = await buildOcrQueueItem(
        database,
        itemType,
        itemId,
        sdId,
        result.attachmentId
      );
      if (queueItem) {
        console.log('[PDF] Enqueuing OCR for fresh add:', result.attachmentId);
        ctx.ocrQueue.enqueue(queueItem);
      } else {
        console.warn('[PDF] buildOcrQueueItem returned null for fresh add:', result.attachmentId);
      }
    } else if (itemType === 'note') {
      console.warn('[PDF] ocrQueue is not available, skipping OCR for fresh add');
    }

    return result;
  };
}

/**
 * Open file picker and add PDF attachment
 */
function handlePickAndAddPdf(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<StorePDFResult | null> => {
    const { database } = ctx;

    // Show file picker dialog
    const result = await dialog.showOpenDialog({
      title: 'Select PDF',
      buttonLabel: 'Insert',
      properties: ['openFile'],
      filters: [
        {
          name: 'PDF Documents',
          extensions: ['pdf'],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    if (!filePath) {
      return null;
    }

    const pdfService = new PDFStorageService(database, getActivityLogger);

    const pdfResult = await pdfService.storePDF({
      itemType,
      itemId,
      sdId,
      filePath,
    });

    console.log('[PDF] Picked and added PDF:', {
      itemType,
      itemId,
      attachmentId: pdfResult.attachmentId,
      pageCount: pdfResult.pageCount,
    });

    // Enqueue OCR for note-attached PDFs (Wave 1: notes only)
    if (itemType === 'note' && ctx.ocrQueue) {
      const queueItem = await buildOcrQueueItem(
        database,
        itemType,
        itemId,
        sdId,
        pdfResult.attachmentId
      );
      if (queueItem) {
        console.log('[PDF] Enqueuing OCR for picked PDF:', pdfResult.attachmentId);
        ctx.ocrQueue.enqueue(queueItem);
      } else {
        console.warn(
          '[PDF] buildOcrQueueItem returned null for picked PDF:',
          pdfResult.attachmentId
        );
      }
    } else if (itemType === 'note') {
      console.warn('[PDF] ocrQueue is not available, skipping OCR for picked PDF');
    }

    return pdfResult;
  };
}

/**
 * Get file path for a PDF attachment
 *
 * Falls back to disk-discovery when the attachment isn't in the local database
 * (e.g., a PDF synced from another machine before the DB has been updated).
 * If the file exists on disk, registers a minimal DB record so future lookups
 * are fast and the attachment is queryable.
 */
function handleGetPdfPath(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      console.warn('[PDF] getPdfPath: storage directory not found in DB', {
        sdId,
        itemType,
        itemId,
        attachmentId,
      });
      return null;
    }

    // Create storage path (needed for both DB-hit and disk-fallback paths)
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });

    const itemPaths =
      itemType === 'note' ? sdStructure.getNotePaths(itemId) : sdStructure.getTaskPaths(itemId);
    const attachmentsPath = fsAdapter.joinPath(itemPaths.root, 'attachments');
    const pdfPath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}.pdf`);

    // Resolve by physical presence: if the PDF file exists at the computed path, serve it —
    // regardless of whether a DB record exists or what `type` it claims. A stale or incorrect
    // DB row must never block a file the user can see on disk (NOTE-x1z: this previously broke
    // in-app preview, export, and Open-in-System-Viewer alike, since all three share this resolver).
    const existsOnDisk = await fsAdapter.exists(pdfPath);
    const attachment = await database.getAttachment(attachmentId);

    if (!existsOnDisk) {
      console.warn('[PDF] getPdfPath: PDF file not found on disk', {
        attachmentId,
        itemType,
        itemId,
        sdId,
        pdfPath,
        dbType: attachment ? attachment.type : null,
      });
      return null;
    }

    // File exists but isn't registered yet (e.g. synced from another machine) — register a
    // minimal record (best-effort) so future lookups are instant and the attachment is queryable.
    if (!attachment) {
      try {
        const stats = await fs.stat(pdfPath);
        await database.upsertAttachment({
          id: attachmentId,
          sdId,
          itemId,
          filename: `${attachmentId}.pdf`,
          mimeType: 'application/pdf',
          type: 'pdf',
          size: stats.size,
          created: stats.ctimeMs,
          deletedAt: null,
          width: null,
          height: null,
          pageCount: null,
          pdfTitle: null,
          pdfAuthor: null,
          duration: null,
          codec: null,
        });
        console.log('[PDF] Disk-discovered and registered PDF attachment:', {
          attachmentId,
          itemType,
          itemId,
          sdId,
        });
      } catch (err) {
        // Registration is best-effort; still return the path so the PDF can be viewed
        console.warn('[PDF] Failed to register disk-discovered attachment:', attachmentId, err);
      }
    }

    return pdfPath;
  };
}

/**
 * Get PDF data as buffer for viewing
 */
function handleGetPdfData(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<Uint8Array | null> => {
    // Get PDF path
    const pdfPath = await handleGetPdfPath(ctx)(_event, itemType, itemId, sdId, attachmentId);
    if (!pdfPath) {
      return null;
    }

    // Read file as buffer
    const fsAdapter = new NodeFileSystemAdapter();
    const data = await fsAdapter.readFile(pdfPath);
    return data;
  };
}

/**
 * Export PDF attachment to user-selected location
 */
function handleExportPdf(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> => {
    const { database } = ctx;

    // Get PDF path
    const pdfPath = await handleGetPdfPath(ctx)(_event, itemType, itemId, sdId, attachmentId);
    if (!pdfPath) {
      return false;
    }

    // Get attachment metadata for default filename
    const attachment = await database.getAttachment(attachmentId);
    const defaultFilename = attachment?.filename || 'document.pdf';

    // Show save dialog
    const result = await dialog.showSaveDialog({
      title: 'Export PDF',
      defaultPath: defaultFilename,
      filters: [
        {
          name: 'PDF Documents',
          extensions: ['pdf'],
        },
      ],
    });

    if (result.canceled || !result.filePath) {
      return false;
    }

    // Copy file to selected location
    const fsAdapter = new NodeFileSystemAdapter();
    const pdfData = await fsAdapter.readFile(pdfPath);
    await fsAdapter.writeFile(result.filePath, pdfData);

    console.log('[PDF] Exported PDF:', {
      attachmentId,
      destination: result.filePath,
    });

    return true;
  };
}

/**
 * Get thumbnail path for a PDF attachment
 */
function handleGetThumbnailPath(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      return null;
    }

    // Create storage path
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });

    const itemPaths =
      itemType === 'note' ? sdStructure.getNotePaths(itemId) : sdStructure.getTaskPaths(itemId);
    const attachmentsPath = fsAdapter.joinPath(itemPaths.root, 'attachments');
    const thumbnailPath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}_thumb.jpg`);

    // Check if thumbnail exists
    const exists = await fsAdapter.exists(thumbnailPath);
    return exists ? thumbnailPath : null;
  };
}

/**
 * Get thumbnail data URL for a PDF attachment
 */
function handleGetThumbnailDataUrl(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    // Get thumbnail path first
    const thumbnailPath = await handleGetThumbnailPath(ctx)(
      _event,
      itemType,
      itemId,
      sdId,
      attachmentId
    );

    if (!thumbnailPath) {
      return null;
    }

    // Read thumbnail file
    const fsAdapter = new NodeFileSystemAdapter();
    const data = await fsAdapter.readFile(thumbnailPath);

    // Convert to base64 data URL
    const base64 = Buffer.from(data).toString('base64');
    return `data:image/jpeg;base64,${base64}`;
  };
}

/**
 * Delete PDF attachment (soft delete)
 */
function handleDeletePdf(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: string): Promise<void> => {
    const { database } = ctx;
    const pdfService = new PDFStorageService(database);

    await pdfService.deletePDF(attachmentId);

    console.log('[PDF] Deleted PDF attachment:', { attachmentId });
  };
}

// =============================================================================
// Video Attachment Handler Factories (Phase 10)
// =============================================================================

/**
 * Add a video attachment to a note or task
 */
function handleAddVideo(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    filePath: string
  ): Promise<StoreVideoResult> => {
    const { database } = ctx;
    const videoService = new VideoStorageService(database, getActivityLogger);

    const result = await videoService.storeVideo({
      itemType,
      itemId,
      sdId,
      filePath,
    });

    console.log('[Video] Added video attachment:', {
      itemType,
      itemId,
      attachmentId: result.attachmentId,
      duration: result.duration,
    });

    return result;
  };
}

/**
 * Open file picker and add video attachment
 */
function handlePickAndAddVideo(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<StoreVideoResult | null> => {
    const { database } = ctx;

    // Show file picker dialog
    const result = await dialog.showOpenDialog({
      title: 'Select Video',
      buttonLabel: 'Insert',
      properties: ['openFile'],
      filters: [
        {
          name: 'Video Files',
          extensions: ['mp4', 'webm', 'mov'],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    if (!filePath) {
      return null;
    }

    const videoService = new VideoStorageService(database, getActivityLogger);

    const videoResult = await videoService.storeVideo({
      itemType,
      itemId,
      sdId,
      filePath,
    });

    console.log('[Video] Picked and added video:', {
      itemType,
      itemId,
      attachmentId: videoResult.attachmentId,
      duration: videoResult.duration,
    });

    return videoResult;
  };
}

/**
 * Get file path for a video attachment
 */
function handleGetVideoPath(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      return null;
    }

    // Check if attachment exists in database
    const attachment = await database.getAttachment(attachmentId);
    if (!attachment || attachment.type !== 'video') {
      return null;
    }

    // Create storage path
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });

    const itemPaths =
      itemType === 'note' ? sdStructure.getNotePaths(itemId) : sdStructure.getTaskPaths(itemId);
    const attachmentsPath = fsAdapter.joinPath(itemPaths.root, 'attachments');

    // Get file extension from attachment
    const extension = attachment.filename.split('.').pop() || 'mp4';
    const videoPath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}.${extension}`);

    // Check if file exists
    const exists = await fsAdapter.exists(videoPath);
    return exists ? videoPath : null;
  };
}

/**
 * Export video attachment to user-selected location
 */
function handleExportVideo(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> => {
    const { database } = ctx;

    // Get video path
    const videoPath = await handleGetVideoPath(ctx)(_event, itemType, itemId, sdId, attachmentId);
    if (!videoPath) {
      return false;
    }

    // Get attachment metadata for original filename
    const attachment = await database.getAttachment(attachmentId);
    if (!attachment) {
      return false;
    }

    // Show save dialog
    const result = await dialog.showSaveDialog({
      title: 'Export Video',
      defaultPath: attachment.filename,
      filters: [
        {
          name: 'Video Files',
          extensions: ['mp4', 'webm', 'mov'],
        },
      ],
    });

    if (result.canceled || !result.filePath) {
      return false;
    }

    // Copy file to selected location
    const fsAdapter = new NodeFileSystemAdapter();
    const videoData = await fsAdapter.readFile(videoPath);
    await fsAdapter.writeFile(result.filePath, videoData);

    console.log('[Video] Exported video to:', result.filePath);
    return true;
  };
}

/**
 * Get thumbnail data URL for a video attachment
 */
function handleGetVideoThumbnailDataUrl(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    const { database } = ctx;

    // Get SD from database
    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      return null;
    }

    // Create storage path
    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });

    const itemPaths =
      itemType === 'note' ? sdStructure.getNotePaths(itemId) : sdStructure.getTaskPaths(itemId);
    const attachmentsPath = fsAdapter.joinPath(itemPaths.root, 'attachments');
    const thumbnailPath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}_thumb.jpg`);

    // Check if thumbnail exists
    const exists = await fsAdapter.exists(thumbnailPath);
    if (!exists) {
      return null;
    }

    // Read thumbnail file
    const data = await fsAdapter.readFile(thumbnailPath);

    // Convert to base64 data URL
    const base64 = Buffer.from(data).toString('base64');
    return `data:image/jpeg;base64,${base64}`;
  };
}

/**
 * Delete video attachment (soft delete)
 */
function handleDeleteVideo(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: string): Promise<void> => {
    const { database } = ctx;
    const videoService = new VideoStorageService(database);

    await videoService.deleteVideo(attachmentId);

    console.log('[Video] Deleted video attachment:', { attachmentId });
  };
}

// =============================================================================
// File Attachment Handler Factories
// =============================================================================

/**
 * Add a generic file attachment to a note or task
 */
function handleAddFile(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    filePath: string,
    mimeType: string
  ): Promise<StoreFileResult> => {
    const { database, configManager } = ctx;

    // Enforce hard file size limit
    const { maxMB } = await configManager.getFileSizeSettings();
    const stat = await fs.stat(filePath);
    const sizeMB = stat.size / (1024 * 1024);
    if (sizeMB > maxMB) {
      throw new Error(
        `FILE_TOO_LARGE: File exceeds the ${maxMB} MB limit (${sizeMB.toFixed(1)} MB)`
      );
    }

    // Derive MIME type from extension if not provided (e.g. for dropped files on macOS)
    let resolvedMimeType = mimeType;
    if (!resolvedMimeType) {
      const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
      resolvedMimeType = EXTENSION_TO_MIME_TYPE[`.${ext}`] ?? 'application/octet-stream';
    }

    const fileService = new FileAttachmentStorage(database, getActivityLogger);

    const result = await fileService.storeFile({
      itemType,
      itemId,
      sdId,
      filePath,
      mimeType: resolvedMimeType,
    });

    console.log('[File] Added file attachment:', {
      itemType,
      itemId,
      attachmentId: result.attachmentId,
      mimeType: result.mimeType,
    });

    return result;
  };
}

/**
 * Open file picker and add file attachment
 */
function handlePickAndAddFile(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<StoreFileResult | null> => {
    const { database, configManager } = ctx;

    // Show file picker dialog
    const result = await dialog.showOpenDialog({
      title: 'Select File',
      buttonLabel: 'Insert',
      properties: ['openFile'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    if (!filePath) {
      return null;
    }

    // Enforce hard file size limit
    const { maxMB } = await configManager.getFileSizeSettings();
    const stat = await fs.stat(filePath);
    const sizeMB = stat.size / (1024 * 1024);
    if (sizeMB > maxMB) {
      throw new Error(
        `FILE_TOO_LARGE: File exceeds the ${maxMB} MB limit (${sizeMB.toFixed(1)} MB)`
      );
    }

    // Derive MIME type from extension
    const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = EXTENSION_TO_MIME_TYPE[`.${ext}`] ?? 'application/octet-stream';

    const fileService = new FileAttachmentStorage(database, getActivityLogger);

    const fileResult = await fileService.storeFile({
      itemType,
      itemId,
      sdId,
      filePath,
      mimeType,
    });

    console.log('[File] Picked and added file:', {
      itemType,
      itemId,
      attachmentId: fileResult.attachmentId,
    });

    return fileResult;
  };
}

/**
 * Get file path for a generic file attachment
 */
function handleGetFilePath(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<string | null> => {
    const { database } = ctx;

    console.log('[File] getFilePath called:', { itemType, itemId, sdId, attachmentId });

    const sd = await database.getStorageDir(sdId);
    if (!sd) {
      console.log('[File] getFilePath: SD not found for sdId:', sdId);
      return null;
    }

    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });

    let attachment = await database.getAttachment(attachmentId);
    console.log(
      '[File] getFilePath: attachment from DB:',
      attachment
        ? { type: attachment.type, filename: attachment.filename, deletedAt: attachment.deletedAt }
        : null
    );

    // If not in DB (e.g. cross-instance sync: file arrived via filesystem but DB not yet populated),
    // try reading the metadata sidecar from disk and lazily populate the DB.
    if (!attachment || attachment.type !== 'file') {
      const mediaStorage = new MediaStorage(fsAdapter, sdStructure);
      const metadataPath = mediaStorage.getMediaMetadataPath(itemType, itemId, attachmentId);
      console.log('[File] getFilePath: trying sidecar at:', metadataPath);
      try {
        const raw = await fs.readFile(metadataPath, 'utf-8');
        const metadata = JSON.parse(raw) as MediaMetadata;
        await database.upsertAttachment({
          id: attachmentId,
          sdId,
          itemId,
          filename: metadata.filename,
          mimeType: metadata.mimeType,
          type: 'file',
          size: metadata.size,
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
        attachment = await database.getAttachment(attachmentId);
      } catch (err) {
        console.log('[File] getFilePath: sidecar not readable, returning null:', err);
        return null;
      }
    }

    if (!attachment) {
      console.log('[File] getFilePath: attachment still null after sidecar attempt');
      return null;
    }
    if (attachment.deletedAt !== null) {
      console.log('[File] getFilePath: attachment is soft-deleted');
      return null;
    }

    const itemPaths =
      itemType === 'note' ? sdStructure.getNotePaths(itemId) : sdStructure.getTaskPaths(itemId);
    const attachmentsPath = fsAdapter.joinPath(itemPaths.root, 'attachments');

    // Derive extension from filename
    const ext = attachment.filename.includes('.') ? attachment.filename.split('.').pop()! : 'bin';
    const filePath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}.${ext}`);

    const exists = await fsAdapter.exists(filePath);
    console.log('[File] getFilePath result:', { filePath, exists, sdPath: sd.path });
    return exists ? filePath : null;
  };
}

/**
 * Export file attachment to user-selected location
 */
function handleExportFile(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<boolean> => {
    const { database } = ctx;

    const filePath = await handleGetFilePath(ctx)(_event, itemType, itemId, sdId, attachmentId);
    if (!filePath) {
      return false;
    }

    const attachment = await database.getAttachment(attachmentId);
    if (!attachment) {
      return false;
    }

    const result = await dialog.showSaveDialog({
      title: 'Export File',
      defaultPath: attachment.filename,
    });

    if (result.canceled || !result.filePath) {
      return false;
    }

    const fsAdapter = new NodeFileSystemAdapter();
    const fileData = await fsAdapter.readFile(filePath);
    await fsAdapter.writeFile(result.filePath, fileData);

    console.log('[File] Exported file to:', result.filePath);
    return true;
  };
}

/**
 * Delete file attachment (soft delete)
 */
function handleDeleteFile(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: string): Promise<void> => {
    const { database } = ctx;
    const fileService = new FileAttachmentStorage(database);

    await fileService.deleteFile(attachmentId);

    console.log('[File] Deleted file attachment:', { attachmentId });
  };
}

// =============================================================================
// Utility handlers
// =============================================================================

/**
 * Get attachment by ID (for E2E tests)
 */
function handleGetAttachment(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    attachmentId: string
  ): Promise<{ id: string; deleted_at: number | null } | null> => {
    const { database } = ctx;

    const attachment = await database.getAttachment(attachmentId);
    if (!attachment) {
      return null;
    }

    // Return only the fields needed for E2E tests
    return {
      id: attachment.id,
      deleted_at: attachment.deletedAt,
    };
  };
}

/**
 * Get all pending DOIs for a note's PDF attachments.
 * Returns attachments that have non-null dois stored in the DB.
 */
function handleGetPendingDois(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string
  ): Promise<{ attachmentId: string; dois: string[] }[]> => {
    const { database } = ctx;

    const sd = await database.getStorageDir(sdId);
    if (!sd) return [];

    const fsAdapter = new NodeFileSystemAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const mediaStorage = new MediaStorage(fsAdapter, sdStructure);
    const attachmentsDir = mediaStorage.getItemMediaPath(itemType, itemId);

    let files: string[];
    try {
      files = await fs.readdir(attachmentsDir);
    } catch {
      return [];
    }

    const pdfIds = files.filter((f) => f.endsWith('.pdf')).map((f) => path.basename(f, '.pdf'));
    const results: { attachmentId: string; dois: string[] }[] = [];

    for (const attachmentId of pdfIds) {
      const att = await database.getAttachment(attachmentId);
      if (att?.dois && att.dois.length > 0) {
        results.push({ attachmentId, dois: att.dois });
      }
    }

    return results;
  };
}

/**
 * Clear (mark as consumed) the DOIs for a specific attachment.
 */
function handleClearDois(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: string): Promise<void> => {
    await ctx.database.setAttachmentDois(attachmentId, null);
  };
}

/**
 * Force re-OCR for a PDF attachment:
 * - Deletes the OCR sidecar file
 * - Clears extracted_text and dois in the DB
 * - Re-enqueues the attachment for OCR processing
 */
function handleForceReOcr(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemType: 'note' | 'task',
    itemId: string,
    sdId: string,
    attachmentId: string
  ): Promise<void> => {
    if (!ctx.ocrQueue) return;

    const queueItem = await buildOcrQueueItem(ctx.database, itemType, itemId, sdId, attachmentId);
    if (!queueItem) return;

    const { attachmentsDir } = queueItem;

    // Delete the sidecar so processItem skips the "already done" check
    const sidecarPath = getOcrSidecarPath(attachmentsDir, attachmentId);
    try {
      await fs.unlink(sidecarPath);
    } catch {
      // Sidecar may not exist yet — that's fine
    }

    // Reset DB fields so the attachment shows as unprocessed
    await ctx.database.setExtractedText(attachmentId, '');
    await ctx.database.setAttachmentDois(attachmentId, null);

    ctx.ocrQueue.enqueue(queueItem);
    console.log('[PDF] Force re-OCR enqueued:', { itemType, itemId, attachmentId });
  };
}

/**
 * List all non-deleted attachments for a note or task.
 * Returns attachments sorted by creation date ascending.
 */
function handleListNoteAttachments(ctx: HandlerContext) {
  return (_event: IpcMainInvokeEvent, _itemType: 'note' | 'task', itemId: string, sdId: string) => {
    return ctx.database.getAttachmentsByItemId(itemId, sdId);
  };
}
