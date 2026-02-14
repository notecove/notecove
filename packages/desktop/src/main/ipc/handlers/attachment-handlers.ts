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
 * - website/technical_documents/cross-sd-move-state-machine.md for attachment handling in moves
 */

import { ipcMain, dialog, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import {
  ImageStorage,
  SyncDirectoryStructure,
  type AttachmentMetadata,
  type AttachmentInfo,
  type AttachmentItemType,
  type ActivityLogger,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { PDFStorageService, type StorePDFResult } from '../../services/pdf-storage';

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

    return pdfResult;
  };
}

/**
 * Get file path for a PDF attachment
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
      return null;
    }

    // Check if attachment exists in database
    const attachment = await database.getAttachment(attachmentId);
    if (!attachment || attachment.type !== 'pdf') {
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
    const pdfPath = fsAdapter.joinPath(attachmentsPath, `${attachmentId}.pdf`);

    // Check if file exists
    const exists = await fsAdapter.exists(pdfPath);
    return exists ? pdfPath : null;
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
