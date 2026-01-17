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

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import {
  ImageStorage,
  SyncDirectoryStructure,
  type AttachmentMetadata,
  type AttachmentInfo,
  type AttachmentItemType,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';

/**
 * Register all attachment IPC handlers
 */
export function registerAttachmentHandlers(ctx: HandlerContext): void {
  ipcMain.handle('attachment:save', handleAttachmentSave(ctx));
  ipcMain.handle('attachment:read', handleAttachmentRead(ctx));
  ipcMain.handle('attachment:readMetadata', handleAttachmentReadMetadata(ctx));
  ipcMain.handle('attachment:delete', handleAttachmentDelete(ctx));
  ipcMain.handle('attachment:list', handleAttachmentList(ctx));
  ipcMain.handle('attachment:exists', handleAttachmentExists(ctx));
}

/**
 * Unregister all attachment IPC handlers
 */
export function unregisterAttachmentHandlers(): void {
  ipcMain.removeHandler('attachment:save');
  ipcMain.removeHandler('attachment:read');
  ipcMain.removeHandler('attachment:readMetadata');
  ipcMain.removeHandler('attachment:delete');
  ipcMain.removeHandler('attachment:list');
  ipcMain.removeHandler('attachment:exists');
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
