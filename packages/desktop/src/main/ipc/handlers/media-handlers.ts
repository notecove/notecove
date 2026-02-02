/**
 * Media Handlers (Phase 12, updated Phase 19.5)
 *
 * IPC handlers for new ordinal-based media storage.
 * Media is stored per-note or per-task with auto-incrementing ordinals.
 *
 * Storage structure (Phase 19.5: Co-located with items):
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{ordinal}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{ordinal}.{ext}
 * - Metadata: {ordinal}.meta.json
 *
 * @see packages/shared/src/storage/media-storage.ts
 * @see plans/separate-task-storage/PLAN.md Phase 19.5
 */

import { ipcMain, dialog, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs/promises';
import type { HandlerContext } from './types';
import {
  MediaStorage,
  isSupportedMimeType,
  getMimeTypeFromExtension,
  SyncDirectoryStructure,
  type MediaInfo,
  type MediaItemType,
  type MediaMetadata,
  type ActivityLogger,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';

/**
 * Result of saving media for a note/task
 */
export interface SaveMediaForItemResult {
  ordinal: number;
  filename: string;
  metadataFilename: string;
  mediaRef: string; // "notes_{noteId}_{ordinal}" or "tasks_{taskId}_{ordinal}"
}

/**
 * Result of getting media data URL
 */
export interface GetMediaDataUrlResult {
  dataUrl: string;
  mimeType: string;
  metadata: MediaMetadata | null;
}

/**
 * Register all media IPC handlers
 */
export function registerMediaHandlers(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
): void {
  ipcMain.handle('media:saveForNote', handleMediaSaveForNote(ctx, getActivityLogger));
  ipcMain.handle('media:saveForTask', handleMediaSaveForTask(ctx, getActivityLogger));
  ipcMain.handle('media:getDataUrlForNote', handleMediaGetDataUrlForNote(ctx));
  ipcMain.handle('media:getDataUrlForTask', handleMediaGetDataUrlForTask(ctx));
  ipcMain.handle('media:getPathForNote', handleMediaGetPathForNote(ctx));
  ipcMain.handle('media:getPathForTask', handleMediaGetPathForTask(ctx));
  ipcMain.handle('media:listForNote', handleMediaListForNote(ctx));
  ipcMain.handle('media:listForTask', handleMediaListForTask(ctx));
  ipcMain.handle('media:deleteForNote', handleMediaDeleteForNote(ctx));
  ipcMain.handle('media:deleteForTask', handleMediaDeleteForTask(ctx));
  ipcMain.handle('media:getByRef', handleMediaGetByRef(ctx));
  ipcMain.handle('media:pickAndSaveForNote', handleMediaPickAndSaveForNote(ctx, getActivityLogger));
  ipcMain.handle('media:pickAndSaveForTask', handleMediaPickAndSaveForTask(ctx, getActivityLogger));
}

/**
 * Unregister all media IPC handlers
 */
export function unregisterMediaHandlers(): void {
  ipcMain.removeHandler('media:saveForNote');
  ipcMain.removeHandler('media:saveForTask');
  ipcMain.removeHandler('media:getDataUrlForNote');
  ipcMain.removeHandler('media:getDataUrlForTask');
  ipcMain.removeHandler('media:getPathForNote');
  ipcMain.removeHandler('media:getPathForTask');
  ipcMain.removeHandler('media:listForNote');
  ipcMain.removeHandler('media:listForTask');
  ipcMain.removeHandler('media:deleteForNote');
  ipcMain.removeHandler('media:deleteForTask');
  ipcMain.removeHandler('media:getByRef');
  ipcMain.removeHandler('media:pickAndSaveForNote');
  ipcMain.removeHandler('media:pickAndSaveForTask');
}

/**
 * Parse a media reference string
 * Format: "notes_{noteId}_{attachmentId}" or "tasks_{taskId}_{attachmentId}"
 * attachmentId can be a numeric ordinal ("0", "42") or a base32 ID ("jjcpg6gw1hab7gr31ae1n74y24")
 */
export function parseMediaRef(
  mediaRef: string
): { itemType: MediaItemType; itemId: string; attachmentId: string } | null {
  const notesMatch = mediaRef.match(/^notes_(.+)_([a-z0-9]+)$/);
  if (notesMatch && notesMatch[1] && notesMatch[2]) {
    return {
      itemType: 'note',
      itemId: notesMatch[1],
      attachmentId: notesMatch[2],
    };
  }

  const tasksMatch = mediaRef.match(/^tasks_(.+)_([a-z0-9]+)$/);
  if (tasksMatch && tasksMatch[1] && tasksMatch[2]) {
    return {
      itemType: 'task',
      itemId: tasksMatch[1],
      attachmentId: tasksMatch[2],
    };
  }

  return null;
}

/**
 * Create a media reference string
 */
export function createMediaRef(
  itemType: MediaItemType,
  itemId: string,
  attachmentId: string | number
): string {
  const prefix = itemType === 'note' ? 'notes' : 'tasks';
  return `${prefix}_${itemId}_${attachmentId}`;
}

// =============================================================================
// Helper Functions
// =============================================================================

async function createMediaStorage(
  ctx: HandlerContext,
  sdId: string
): Promise<{ mediaStorage: MediaStorage; sdPath: string } | null> {
  const sd = await ctx.database.getStorageDir(sdId);
  if (!sd) {
    return null;
  }

  const fsAdapter = new NodeFileSystemAdapter();
  const sdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: sdId,
    path: sd.path,
    label: sd.name,
  });

  return {
    mediaStorage: new MediaStorage(fsAdapter, sdStructure),
    sdPath: sd.path,
  };
}

// =============================================================================
// Save Handlers
// =============================================================================

function handleMediaSaveForNote(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    noteId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string
  ): Promise<SaveMediaForItemResult> => {
    if (!isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported media type: ${mimeType}`);
    }

    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    const result = await storage.mediaStorage.saveMedia(
      'note',
      noteId,
      data,
      mimeType,
      originalFilename
    );

    const mediaRef = createMediaRef('note', noteId, result.attachmentId);

    // Log activity for cross-instance sync
    if (getActivityLogger) {
      const logger = getActivityLogger(sdId);
      if (logger) {
        await logger.recordActivity('media-note', noteId, result.ordinal);
      }
    }

    console.log(`[Media] Saved media for note: ${mediaRef}`);

    return {
      ordinal: result.ordinal,
      filename: result.filename,
      metadataFilename: result.metadataFilename,
      mediaRef,
    };
  };
}

function handleMediaSaveForTask(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string
  ): Promise<SaveMediaForItemResult> => {
    if (!isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported media type: ${mimeType}`);
    }

    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    const result = await storage.mediaStorage.saveMedia(
      'task',
      taskId,
      data,
      mimeType,
      originalFilename
    );

    const mediaRef = createMediaRef('task', taskId, result.attachmentId);

    // Log activity for cross-instance sync
    if (getActivityLogger) {
      const logger = getActivityLogger(sdId);
      if (logger) {
        await logger.recordActivity('media-task', taskId, result.ordinal);
      }
    }

    console.log(`[Media] Saved media for task: ${mediaRef}`);

    return {
      ordinal: result.ordinal,
      filename: result.filename,
      metadataFilename: result.metadataFilename,
      mediaRef,
    };
  };
}

// =============================================================================
// Get Data URL Handlers
// =============================================================================

function handleMediaGetDataUrlForNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    noteId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const data = await storage.mediaStorage.readMedia('note', noteId, ordinal, mimeType);
    if (!data) {
      return null;
    }

    const base64 = Buffer.from(data).toString('base64');
    return `data:${mimeType};base64,${base64}`;
  };
}

function handleMediaGetDataUrlForTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const data = await storage.mediaStorage.readMedia('task', taskId, ordinal, mimeType);
    if (!data) {
      return null;
    }

    const base64 = Buffer.from(data).toString('base64');
    return `data:${mimeType};base64,${base64}`;
  };
}

// =============================================================================
// Get Path Handlers
// =============================================================================

function handleMediaGetPathForNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    noteId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const exists = await storage.mediaStorage.mediaExists('note', noteId, ordinal, mimeType);
    if (!exists) {
      return null;
    }

    return storage.mediaStorage.getMediaFilePath('note', noteId, ordinal, mimeType);
  };
}

function handleMediaGetPathForTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const exists = await storage.mediaStorage.mediaExists('task', taskId, ordinal, mimeType);
    if (!exists) {
      return null;
    }

    return storage.mediaStorage.getMediaFilePath('task', taskId, ordinal, mimeType);
  };
}

// =============================================================================
// List Handlers
// =============================================================================

function handleMediaListForNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, noteId: string): Promise<MediaInfo[]> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return [];
    }

    return storage.mediaStorage.listMedia('note', noteId);
  };
}

function handleMediaListForTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, taskId: string): Promise<MediaInfo[]> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return [];
    }

    return storage.mediaStorage.listMedia('task', taskId);
  };
}

// =============================================================================
// Delete Handlers
// =============================================================================

function handleMediaDeleteForNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    noteId: string,
    ordinal: number,
    mimeType: string
  ): Promise<void> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    await storage.mediaStorage.deleteMedia('note', noteId, ordinal, mimeType);
    console.log(`[Media] Deleted media for note: notes_${noteId}_${ordinal}`);
  };
}

function handleMediaDeleteForTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    ordinal: number,
    mimeType: string
  ): Promise<void> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    await storage.mediaStorage.deleteMedia('task', taskId, ordinal, mimeType);
    console.log(`[Media] Deleted media for task: tasks_${taskId}_${ordinal}`);
  };
}

// =============================================================================
// Get By Reference Handler (unified lookup)
// =============================================================================

/**
 * Handle media lookup by reference string
 * Supports both new format (notes_{noteId}_{ordinal}) and legacy format ({hash})
 */
function handleMediaGetByRef(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    mediaRef: string
  ): Promise<{
    dataUrl: string;
    mimeType: string;
    metadata: MediaMetadata | null;
  } | null> => {
    // Try to parse as new format first
    const parsed = parseMediaRef(mediaRef);

    if (parsed) {
      // New format: notes_{noteId}_{attachmentId} or tasks_{taskId}_{attachmentId}
      const storage = await createMediaStorage(ctx, sdId);
      if (!storage) {
        return null;
      }

      // Discover the media on disk (we don't know the mimeType)
      const discovered = await storage.mediaStorage.discoverMediaOnDisk(
        parsed.itemType,
        parsed.itemId,
        parsed.attachmentId
      );

      if (!discovered) {
        return null;
      }

      // Read the data
      const data = await storage.mediaStorage.readMedia(
        parsed.itemType,
        parsed.itemId,
        parsed.attachmentId,
        discovered.mimeType
      );

      if (!data) {
        return null;
      }

      // Read metadata
      const metadata = await storage.mediaStorage.readMediaMetadata(
        parsed.itemType,
        parsed.itemId,
        parsed.attachmentId
      );

      const base64 = Buffer.from(data).toString('base64');
      return {
        dataUrl: `data:${discovered.mimeType};base64,${base64}`,
        mimeType: discovered.mimeType,
        metadata,
      };
    }

    // Legacy format: try hash-based lookup
    // This will be handled by the existing image handlers for backward compatibility
    // Return null here to signal the caller should fall back to legacy handlers
    return null;
  };
}

// =============================================================================
// File Picker Handlers
// =============================================================================

/**
 * Handle opening file picker and saving images for a note
 * Returns array of mediaRefs (e.g., ["notes_abc123_0", "notes_abc123_1"])
 */
function handleMediaPickAndSaveForNote(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (_event: IpcMainInvokeEvent, sdId: string, noteId: string): Promise<string[]> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Show file picker dialog
    const result = await dialog.showOpenDialog({
      title: 'Select Images',
      buttonLabel: 'Insert',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'heif'],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }

    const mediaRefs: string[] = [];

    // Process each selected file
    for (const filePath of result.filePaths) {
      try {
        // Read file data
        const data = await fs.readFile(filePath);

        // Determine MIME type from extension
        const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
        const mimeType = getMimeTypeFromExtension(ext);

        if (!mimeType || !isSupportedMimeType(mimeType)) {
          console.warn(`[Media] Skipping unsupported file type: ${filePath}`);
          continue;
        }

        // Get original filename
        const originalFilename = filePath.split('/').pop() ?? `image.${ext}`;

        // Save the media
        const saveResult = await storage.mediaStorage.saveMedia(
          'note',
          noteId,
          new Uint8Array(data),
          mimeType,
          originalFilename
        );

        const mediaRef = createMediaRef('note', noteId, saveResult.attachmentId);
        mediaRefs.push(mediaRef);

        // Log activity for cross-instance sync
        if (getActivityLogger) {
          const logger = getActivityLogger(sdId);
          if (logger) {
            await logger.recordActivity('media-note', noteId, saveResult.ordinal);
          }
        }

        console.log(`[Media] Picked and saved for note: ${mediaRef}`);
      } catch (err) {
        console.error(`[Media] Failed to save picked file ${filePath}:`, err);
      }
    }

    return mediaRefs;
  };
}

/**
 * Handle opening file picker and saving images for a task
 * Returns array of mediaRefs (e.g., ["tasks_abc123_0", "tasks_abc123_1"])
 */
function handleMediaPickAndSaveForTask(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (_event: IpcMainInvokeEvent, sdId: string, taskId: string): Promise<string[]> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    // Show file picker dialog
    const result = await dialog.showOpenDialog({
      title: 'Select Images',
      buttonLabel: 'Insert',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'heif'],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }

    const mediaRefs: string[] = [];

    // Process each selected file
    for (const filePath of result.filePaths) {
      try {
        // Read file data
        const data = await fs.readFile(filePath);

        // Determine MIME type from extension
        const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
        const mimeType = getMimeTypeFromExtension(ext);

        if (!mimeType || !isSupportedMimeType(mimeType)) {
          console.warn(`[Media] Skipping unsupported file type: ${filePath}`);
          continue;
        }

        // Get original filename
        const originalFilename = filePath.split('/').pop() ?? `image.${ext}`;

        // Save the media
        const saveResult = await storage.mediaStorage.saveMedia(
          'task',
          taskId,
          new Uint8Array(data),
          mimeType,
          originalFilename
        );

        const mediaRef = createMediaRef('task', taskId, saveResult.attachmentId);
        mediaRefs.push(mediaRef);

        // Log activity for cross-instance sync
        if (getActivityLogger) {
          const logger = getActivityLogger(sdId);
          if (logger) {
            await logger.recordActivity('media-task', taskId, saveResult.ordinal);
          }
        }

        console.log(`[Media] Picked and saved for task: ${mediaRef}`);
      } catch (err) {
        console.error(`[Media] Failed to save picked file ${filePath}:`, err);
      }
    }

    return mediaRefs;
  };
}
