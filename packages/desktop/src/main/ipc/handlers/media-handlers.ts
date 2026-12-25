/**
 * Media Handlers (Phase 12, updated Phase 19.5, Phase 8 base32 IDs)
 *
 * IPC handlers for media storage, co-located with notes/tasks.
 * Attachment IDs are 26-char Crockford base32 for concurrency safety.
 * Legacy ordinal-based attachments are supported for backward compatibility.
 *
 * Storage structure:
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.{ext}
 * - Channels: {SD}/channels/{first}/{second}/{channelId}/attachments/{attachmentId}.{ext}
 * - Metadata: {attachmentId}.meta.json
 *
 * @see ADR/Storage_Implementation_Tenets.md (Tenet 3: base32 attachment IDs)
 * @see packages/shared/src/storage/media-storage.ts
 */

import { ipcMain, dialog, net, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs/promises';
import type { HandlerContext } from './types';
import {
  MediaStorage,
  isSupportedMimeType,
  getMimeTypeFromExtension,
  SyncDirectoryStructure,
  parseMediaRef as parseMediaRefShared,
  formatMediaRef,
  type MediaInfo,
  type MediaItemType,
  type MediaMetadata,
  type ActivityLogger,
} from '@notecove/shared';
import { getSdFileSystem } from '../../storage/sd-file-system';

/**
 * Result of saving media for a note/task
 */
interface SaveMediaForItemResult {
  attachmentId: string;
  filename: string;
  metadataFilename: string;
  mediaRef: string; // "notes_{noteId}_{attachmentId}" or "tasks_{taskId}_{attachmentId}"
  /** @deprecated Use attachmentId instead. -1 for base32 IDs. */
  ordinal: number;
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
  ipcMain.handle('media:saveForChannel', handleMediaSaveForChannel(ctx, getActivityLogger));
  ipcMain.handle('media:getDataUrlForNote', handleMediaGetDataUrlForNote(ctx));
  ipcMain.handle('media:getDataUrlForTask', handleMediaGetDataUrlForTask(ctx));
  ipcMain.handle('media:getDataUrlForChannel', handleMediaGetDataUrlForChannel(ctx));
  ipcMain.handle('media:getPathForNote', handleMediaGetPathForNote(ctx));
  ipcMain.handle('media:getPathForTask', handleMediaGetPathForTask(ctx));
  ipcMain.handle('media:getPathForChannel', handleMediaGetPathForChannel(ctx));
  ipcMain.handle('media:listForNote', handleMediaListForNote(ctx));
  ipcMain.handle('media:listForTask', handleMediaListForTask(ctx));
  ipcMain.handle('media:listForChannel', handleMediaListForChannel(ctx));
  ipcMain.handle('media:deleteForNote', handleMediaDeleteForNote(ctx));
  ipcMain.handle('media:deleteForTask', handleMediaDeleteForTask(ctx));
  ipcMain.handle('media:deleteForChannel', handleMediaDeleteForChannel(ctx));
  ipcMain.handle('media:getByRef', handleMediaGetByRef(ctx));
  ipcMain.handle('media:pickAndSaveForNote', handleMediaPickAndSaveForNote(ctx, getActivityLogger));
  ipcMain.handle('media:pickAndSaveForTask', handleMediaPickAndSaveForTask(ctx, getActivityLogger));
  ipcMain.handle(
    'media:pickAndSaveForChannel',
    handleMediaPickAndSaveForChannel(ctx, getActivityLogger)
  );
  ipcMain.handle(
    'media:downloadAndSaveForNote',
    handleMediaDownloadAndSaveForNote(ctx, getActivityLogger)
  );
}

/**
 * Unregister all media IPC handlers
 */
export function unregisterMediaHandlers(): void {
  ipcMain.removeHandler('media:saveForNote');
  ipcMain.removeHandler('media:saveForTask');
  ipcMain.removeHandler('media:saveForChannel');
  ipcMain.removeHandler('media:getDataUrlForNote');
  ipcMain.removeHandler('media:getDataUrlForTask');
  ipcMain.removeHandler('media:getDataUrlForChannel');
  ipcMain.removeHandler('media:getPathForNote');
  ipcMain.removeHandler('media:getPathForTask');
  ipcMain.removeHandler('media:getPathForChannel');
  ipcMain.removeHandler('media:listForNote');
  ipcMain.removeHandler('media:listForTask');
  ipcMain.removeHandler('media:listForChannel');
  ipcMain.removeHandler('media:deleteForNote');
  ipcMain.removeHandler('media:deleteForTask');
  ipcMain.removeHandler('media:deleteForChannel');
  ipcMain.removeHandler('media:getByRef');
  ipcMain.removeHandler('media:pickAndSaveForNote');
  ipcMain.removeHandler('media:pickAndSaveForTask');
  ipcMain.removeHandler('media:pickAndSaveForChannel');
  ipcMain.removeHandler('media:downloadAndSaveForNote');
}

/**
 * Parse a media reference string
 * Format: "notes_{noteId}_{attachmentId}", "tasks_{taskId}_{attachmentId}",
 * or "channels_{channelId}_{attachmentId}"
 * attachmentId can be a base32 ID (26-char) or a legacy ordinal ("0", "42")
 *
 * Delegates to the shared parseMediaRef — this wrapper only adapts the
 * 'notes'/'tasks'/'channels' prefix to this module's 'note'/'task'/'channel' MediaItemType.
 */
export function parseMediaRef(
  mediaRef: string
): { itemType: MediaItemType; itemId: string; attachmentId: string } | null {
  const parsed = parseMediaRefShared(mediaRef);
  if (!parsed) {
    return null;
  }
  const itemType: MediaItemType =
    parsed.prefix === 'notes' ? 'note' : parsed.prefix === 'tasks' ? 'task' : 'channel';
  return {
    itemType,
    itemId: parsed.itemId,
    attachmentId: parsed.attachmentId,
  };
}

/**
 * Create a media reference string
 * @param attachmentId Base32 ID or ordinal string (e.g., "0a1b2c3d..." or "0")
 */
export function createMediaRef(
  itemType: MediaItemType,
  itemId: string,
  attachmentId: string
): string {
  const prefix = itemType === 'note' ? 'notes' : itemType === 'task' ? 'tasks' : 'channels';
  return formatMediaRef(prefix, itemId, attachmentId);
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

  const fsAdapter = getSdFileSystem();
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
        await logger.recordMediaActivity('media-note', noteId, result.attachmentId);
      }
    }

    console.log(`[Media] Saved media for note: ${mediaRef}`);

    return {
      attachmentId: result.attachmentId,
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
        await logger.recordMediaActivity('media-task', taskId, result.attachmentId);
      }
    }

    console.log(`[Media] Saved media for task: ${mediaRef}`);

    return {
      attachmentId: result.attachmentId,
      ordinal: result.ordinal,
      filename: result.filename,
      metadataFilename: result.metadataFilename,
      mediaRef,
    };
  };
}

function handleMediaSaveForChannel(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    channelId: string,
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
      'channel',
      channelId,
      data,
      mimeType,
      originalFilename
    );

    const mediaRef = createMediaRef('channel', channelId, result.attachmentId);

    // Log activity for cross-instance sync
    if (getActivityLogger) {
      const logger = getActivityLogger(sdId);
      if (logger) {
        await logger.recordMediaActivity('media-channel', channelId, result.attachmentId);
      }
    }

    console.log(`[Media] Saved media for channel: ${mediaRef}`);

    return {
      attachmentId: result.attachmentId,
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
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const data = await storage.mediaStorage.readMedia('note', noteId, attachmentId, mimeType);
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
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const data = await storage.mediaStorage.readMedia('task', taskId, attachmentId, mimeType);
    if (!data) {
      return null;
    }

    const base64 = Buffer.from(data).toString('base64');
    return `data:${mimeType};base64,${base64}`;
  };
}

function handleMediaGetDataUrlForChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const data = await storage.mediaStorage.readMedia('channel', channelId, attachmentId, mimeType);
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
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const exists = await storage.mediaStorage.mediaExists('note', noteId, attachmentId, mimeType);
    if (!exists) {
      return null;
    }

    return storage.mediaStorage.getMediaFilePath('note', noteId, attachmentId, mimeType);
  };
}

function handleMediaGetPathForTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const exists = await storage.mediaStorage.mediaExists('task', taskId, attachmentId, mimeType);
    if (!exists) {
      return null;
    }

    return storage.mediaStorage.getMediaFilePath('task', taskId, attachmentId, mimeType);
  };
}

function handleMediaGetPathForChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return null;
    }

    const exists = await storage.mediaStorage.mediaExists(
      'channel',
      channelId,
      attachmentId,
      mimeType
    );
    if (!exists) {
      return null;
    }

    return storage.mediaStorage.getMediaFilePath('channel', channelId, attachmentId, mimeType);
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

function handleMediaListForChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    channelId: string
  ): Promise<MediaInfo[]> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      return [];
    }

    return storage.mediaStorage.listMedia('channel', channelId);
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
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    await storage.mediaStorage.deleteMedia('note', noteId, attachmentId, mimeType);
    console.log(`[Media] Deleted media for note: notes_${noteId}_${attachmentId}`);
  };
}

function handleMediaDeleteForTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    taskId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    await storage.mediaStorage.deleteMedia('task', taskId, attachmentId, mimeType);
    console.log(`[Media] Deleted media for task: tasks_${taskId}_${attachmentId}`);
  };
}

function handleMediaDeleteForChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    await storage.mediaStorage.deleteMedia('channel', channelId, attachmentId, mimeType);
    console.log(`[Media] Deleted media for channel: channels_${channelId}_${attachmentId}`);
  };
}

// =============================================================================
// Get By Reference Handler (unified lookup)
// =============================================================================

/**
 * Handle media lookup by reference string
 * Supports new format (notes_{noteId}_{attachmentId}), ordinal format (notes_{noteId}_{ordinal}),
 * and legacy hash format ({hash})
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
          ctx.logger.warn(`[Media] Skipping unsupported file type: ${filePath}`);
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
            await logger.recordMediaActivity('media-note', noteId, saveResult.attachmentId);
          }
        }

        console.log(`[Media] Picked and saved for note: ${mediaRef}`);
      } catch (err) {
        ctx.logger.error(
          `[Media] Failed to save picked file ${filePath}`,
          err instanceof Error ? err : undefined
        );
      }
    }

    return mediaRefs;
  };
}

/**
 * Download an image from a URL and save it as Phase 12 media for a note.
 * Used by the TipTap Image extension's markdown input rule (![](url)) so that
 * URL-pasted images are stored in Phase 12 format (like drag/picker images),
 * instead of the legacy hash-based image table.
 *
 * Supports both http(s):// and file:// URLs.
 * Returns the mediaRef string ("notes_{noteId}_{attachmentId}") on success.
 */
function handleMediaDownloadAndSaveForNote(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    noteId: string,
    url: string
  ): Promise<string> => {
    const storage = await createMediaStorage(ctx, sdId);
    if (!storage) {
      throw new Error(`Storage directory not found: ${sdId}`);
    }

    let imageData: Uint8Array;
    let mimeType: string | null = null;
    let filename: string;

    // Handle file:// URLs by reading from local filesystem
    if (url.startsWith('file://')) {
      const filePath = url.replace('file://', '');
      try {
        const data = await fs.readFile(filePath);
        imageData = new Uint8Array(data);
        const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
        mimeType = getMimeTypeFromExtension(ext);
        filename = filePath.split('/').pop() ?? `image.${ext}`;
      } catch {
        throw new Error(`Failed to read local file: ${filePath}`);
      }
    } else {
      // Download from URL using Electron net module
      const response = await new Promise<{ data: Buffer; contentType: string | null }>(
        (resolve, reject) => {
          const request = net.request(url);
          const chunks: Buffer[] = [];
          let contentType: string | null = null;

          request.on('response', (res) => {
            contentType = res.headers['content-type']?.toString() ?? null;
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve({ data: Buffer.concat(chunks), contentType }));
            res.on('error', reject);
          });

          request.on('error', reject);
          request.end();
        }
      );

      imageData = new Uint8Array(response.data);

      if (response.contentType) {
        mimeType = response.contentType.split(';')[0]?.trim() ?? null;
      }

      if (!mimeType) {
        const ext = url.split('.').pop()?.split('?')[0]?.toLowerCase() ?? '';
        mimeType = getMimeTypeFromExtension(ext);
      }

      // Use the last path segment of the URL as the filename
      const urlPath = url.split('?')[0] ?? '';
      filename = urlPath.split('/').pop() ?? 'image';
    }

    if (!mimeType || !isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported image type: ${mimeType ?? 'unknown'}`);
    }

    const saveResult = await storage.mediaStorage.saveMedia(
      'note',
      noteId,
      imageData,
      mimeType,
      filename
    );

    const mediaRef = createMediaRef('note', noteId, saveResult.attachmentId);

    if (getActivityLogger) {
      const logger = getActivityLogger(sdId);
      if (logger) {
        await logger.recordMediaActivity('media-note', noteId, saveResult.attachmentId);
      }
    }

    console.log(`[Media] Downloaded and saved for note: ${mediaRef}`);
    return mediaRef;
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
          ctx.logger.warn(`[Media] Skipping unsupported file type: ${filePath}`);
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
            await logger.recordMediaActivity('media-task', taskId, saveResult.attachmentId);
          }
        }

        console.log(`[Media] Picked and saved for task: ${mediaRef}`);
      } catch (err) {
        ctx.logger.error(
          `[Media] Failed to save picked file ${filePath}`,
          err instanceof Error ? err : undefined
        );
      }
    }

    return mediaRefs;
  };
}

/**
 * Handle opening file picker and saving images for a chat channel (gh#131)
 * Returns array of mediaRefs (e.g., ["channels_abc123_0", "channels_abc123_1"])
 */
function handleMediaPickAndSaveForChannel(
  ctx: HandlerContext,
  getActivityLogger?: (sdId: string) => ActivityLogger | undefined
) {
  return async (_event: IpcMainInvokeEvent, sdId: string, channelId: string): Promise<string[]> => {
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
          ctx.logger.warn(`[Media] Skipping unsupported file type: ${filePath}`);
          continue;
        }

        // Get original filename
        const originalFilename = filePath.split('/').pop() ?? `image.${ext}`;

        // Save the media
        const saveResult = await storage.mediaStorage.saveMedia(
          'channel',
          channelId,
          new Uint8Array(data),
          mimeType,
          originalFilename
        );

        const mediaRef = createMediaRef('channel', channelId, saveResult.attachmentId);
        mediaRefs.push(mediaRef);

        // Log activity for cross-instance sync
        if (getActivityLogger) {
          const logger = getActivityLogger(sdId);
          if (logger) {
            await logger.recordMediaActivity('media-channel', channelId, saveResult.attachmentId);
          }
        }

        console.log(`[Media] Picked and saved for channel: ${mediaRef}`);
      } catch (err) {
        ctx.logger.error(
          `[Media] Failed to save picked file ${filePath}`,
          err instanceof Error ? err : undefined
        );
      }
    }

    return mediaRefs;
  };
}
