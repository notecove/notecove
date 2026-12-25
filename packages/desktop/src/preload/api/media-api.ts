/**
 * Media API (Phase 12, updated Phase 8 base32 IDs)
 *
 * Preload API for media storage, co-located with notes/tasks.
 * Attachment IDs are 26-char Crockford base32 for concurrency safety.
 * Legacy ordinal-based attachments are supported for backward compatibility.
 *
 * @see packages/desktop/src/main/ipc/handlers/media-handlers.ts
 */

import { ipcRenderer } from 'electron';

/**
 * Media info returned from list operations
 */
interface MediaInfo {
  attachmentId: string;
  /** @deprecated Use attachmentId instead */
  ordinal: number;
  filename: string;
  mimeType: string;
  size: number;
  metadata: MediaMetadata | null;
}

/**
 * Media metadata stored in .meta.json files
 */
interface MediaMetadata {
  originalFilename: string;
  mimeType: string;
  size: number;
  createdAt: number;
}

/**
 * Result of saving media
 */
interface SaveMediaResult {
  attachmentId: string;
  /** @deprecated Use attachmentId instead */
  ordinal: number;
  filename: string;
  metadataFilename: string;
  mediaRef: string; // "notes_{noteId}_{attachmentId}" or "tasks_{taskId}_{attachmentId}"
}

/**
 * Result of getting media by reference
 */
interface GetMediaByRefResult {
  dataUrl: string;
  mimeType: string;
  metadata: MediaMetadata | null;
}

export const mediaApi = {
  /**
   * Save media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param data Media binary data
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @param originalFilename Original filename from user
   * @returns { attachmentId, filename, metadataFilename, mediaRef }
   */
  saveForNote: (
    sdId: string,
    noteId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string
  ): Promise<SaveMediaResult> =>
    ipcRenderer.invoke(
      'media:saveForNote',
      sdId,
      noteId,
      data,
      mimeType,
      originalFilename
    ) as Promise<SaveMediaResult>,

  /**
   * Save media for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param data Media binary data
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @param originalFilename Original filename from user
   * @returns { attachmentId, filename, metadataFilename, mediaRef }
   */
  saveForTask: (
    sdId: string,
    taskId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string
  ): Promise<SaveMediaResult> =>
    ipcRenderer.invoke(
      'media:saveForTask',
      sdId,
      taskId,
      data,
      mimeType,
      originalFilename
    ) as Promise<SaveMediaResult>,

  /**
   * Save media for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @param data Media binary data
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @param originalFilename Original filename from user
   * @returns { attachmentId, filename, metadataFilename, mediaRef }
   */
  saveForChannel: (
    sdId: string,
    channelId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string
  ): Promise<SaveMediaResult> =>
    ipcRenderer.invoke(
      'media:saveForChannel',
      sdId,
      channelId,
      data,
      mimeType,
      originalFilename
    ) as Promise<SaveMediaResult>,

  /**
   * Get media data URL for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @returns Base64 data URL or null if not found
   */
  getDataUrlForNote: (
    sdId: string,
    noteId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getDataUrlForNote', sdId, noteId, attachmentId, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media data URL for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @returns Base64 data URL or null if not found
   */
  getDataUrlForTask: (
    sdId: string,
    taskId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getDataUrlForTask', sdId, taskId, attachmentId, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media data URL for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @returns Base64 data URL or null if not found
   */
  getDataUrlForChannel: (
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke(
      'media:getDataUrlForChannel',
      sdId,
      channelId,
      attachmentId,
      mimeType
    ) as Promise<string | null>,

  /**
   * Get media file path for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   * @returns File path or null if not found
   */
  getPathForNote: (
    sdId: string,
    noteId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getPathForNote', sdId, noteId, attachmentId, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media file path for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   * @returns File path or null if not found
   */
  getPathForTask: (
    sdId: string,
    taskId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getPathForTask', sdId, taskId, attachmentId, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media file path for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   * @returns File path or null if not found
   */
  getPathForChannel: (
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke(
      'media:getPathForChannel',
      sdId,
      channelId,
      attachmentId,
      mimeType
    ) as Promise<string | null>,

  /**
   * List all media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @returns Array of media info
   */
  listForNote: (sdId: string, noteId: string): Promise<MediaInfo[]> =>
    ipcRenderer.invoke('media:listForNote', sdId, noteId) as Promise<MediaInfo[]>,

  /**
   * List all media for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @returns Array of media info
   */
  listForTask: (sdId: string, taskId: string): Promise<MediaInfo[]> =>
    ipcRenderer.invoke('media:listForTask', sdId, taskId) as Promise<MediaInfo[]>,

  /**
   * List all media for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @returns Array of media info
   */
  listForChannel: (sdId: string, channelId: string): Promise<MediaInfo[]> =>
    ipcRenderer.invoke('media:listForChannel', sdId, channelId) as Promise<MediaInfo[]>,

  /**
   * Delete media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   */
  deleteForNote: (
    sdId: string,
    noteId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> =>
    ipcRenderer.invoke(
      'media:deleteForNote',
      sdId,
      noteId,
      attachmentId,
      mimeType
    ) as Promise<void>,

  /**
   * Delete media for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   */
  deleteForTask: (
    sdId: string,
    taskId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> =>
    ipcRenderer.invoke(
      'media:deleteForTask',
      sdId,
      taskId,
      attachmentId,
      mimeType
    ) as Promise<void>,

  /**
   * Delete media for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @param attachmentId Attachment ID (base32 or ordinal string/number)
   * @param mimeType MIME type
   */
  deleteForChannel: (
    sdId: string,
    channelId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> =>
    ipcRenderer.invoke(
      'media:deleteForChannel',
      sdId,
      channelId,
      attachmentId,
      mimeType
    ) as Promise<void>,

  /**
   * Get media by reference string
   * Supports new format (notes_{noteId}_{attachmentId}), ordinal format, and legacy hash format
   * @param sdId Storage directory ID
   * @param mediaRef Media reference string
   * @returns Data URL, MIME type, and metadata, or null if not found
   */
  getByRef: (sdId: string, mediaRef: string): Promise<GetMediaByRefResult | null> =>
    ipcRenderer.invoke('media:getByRef', sdId, mediaRef) as Promise<GetMediaByRefResult | null>,

  /**
   * Open file picker and save selected images for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @returns Array of media references
   */
  pickAndSaveForNote: (sdId: string, noteId: string): Promise<string[]> =>
    ipcRenderer.invoke('media:pickAndSaveForNote', sdId, noteId) as Promise<string[]>,

  /**
   * Open file picker and save selected images for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @returns Array of media references
   */
  pickAndSaveForTask: (sdId: string, taskId: string): Promise<string[]> =>
    ipcRenderer.invoke('media:pickAndSaveForTask', sdId, taskId) as Promise<string[]>,

  /**
   * Open file picker and save selected images for a chat channel (gh#131)
   * @param sdId Storage directory ID
   * @param channelId Channel ID
   * @returns Array of media references
   */
  pickAndSaveForChannel: (sdId: string, channelId: string): Promise<string[]> =>
    ipcRenderer.invoke('media:pickAndSaveForChannel', sdId, channelId) as Promise<string[]>,

  /**
   * Download image from URL and save as Phase 12 media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param url Image URL (http/https or file://)
   * @returns mediaRef string ("notes_{noteId}_{attachmentId}")
   */
  downloadAndSaveForNote: (sdId: string, noteId: string, url: string): Promise<string> =>
    ipcRenderer.invoke('media:downloadAndSaveForNote', sdId, noteId, url) as Promise<string>,
};
