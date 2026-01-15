/**
 * Media API (Phase 12)
 *
 * Preload API for new ordinal-based media storage.
 * Media is stored per-note or per-task with auto-incrementing ordinals.
 *
 * @see packages/desktop/src/main/ipc/handlers/media-handlers.ts
 */

import { ipcRenderer } from 'electron';

/**
 * Media info returned from list operations
 */
export interface MediaInfo {
  ordinal: number;
  filename: string;
  mimeType: string;
  size: number;
  metadata: MediaMetadata | null;
}

/**
 * Media metadata stored in .meta.json files
 */
export interface MediaMetadata {
  originalFilename: string;
  mimeType: string;
  size: number;
  createdAt: number;
}

/**
 * Result of saving media
 */
export interface SaveMediaResult {
  ordinal: number;
  filename: string;
  metadataFilename: string;
  mediaRef: string; // "notes_{noteId}_{ordinal}" or "tasks_{taskId}_{ordinal}"
}

/**
 * Result of getting media by reference
 */
export interface GetMediaByRefResult {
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
   * @returns { ordinal, filename, metadataFilename, mediaRef }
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
   * @returns { ordinal, filename, metadataFilename, mediaRef }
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
   * Get media data URL for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param ordinal Media ordinal (0, 1, 2, ...)
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @returns Base64 data URL or null if not found
   */
  getDataUrlForNote: (
    sdId: string,
    noteId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getDataUrlForNote', sdId, noteId, ordinal, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media data URL for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param ordinal Media ordinal (0, 1, 2, ...)
   * @param mimeType MIME type (e.g., 'image/png', 'image/jpeg')
   * @returns Base64 data URL or null if not found
   */
  getDataUrlForTask: (
    sdId: string,
    taskId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getDataUrlForTask', sdId, taskId, ordinal, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media file path for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param ordinal Media ordinal (0, 1, 2, ...)
   * @param mimeType MIME type
   * @returns File path or null if not found
   */
  getPathForNote: (
    sdId: string,
    noteId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getPathForNote', sdId, noteId, ordinal, mimeType) as Promise<
      string | null
    >,

  /**
   * Get media file path for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param ordinal Media ordinal (0, 1, 2, ...)
   * @param mimeType MIME type
   * @returns File path or null if not found
   */
  getPathForTask: (
    sdId: string,
    taskId: string,
    ordinal: number,
    mimeType: string
  ): Promise<string | null> =>
    ipcRenderer.invoke('media:getPathForTask', sdId, taskId, ordinal, mimeType) as Promise<
      string | null
    >,

  /**
   * List all media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @returns Array of media info sorted by ordinal
   */
  listForNote: (sdId: string, noteId: string): Promise<MediaInfo[]> =>
    ipcRenderer.invoke('media:listForNote', sdId, noteId) as Promise<MediaInfo[]>,

  /**
   * List all media for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @returns Array of media info sorted by ordinal
   */
  listForTask: (sdId: string, taskId: string): Promise<MediaInfo[]> =>
    ipcRenderer.invoke('media:listForTask', sdId, taskId) as Promise<MediaInfo[]>,

  /**
   * Delete media for a note
   * @param sdId Storage directory ID
   * @param noteId Note ID
   * @param ordinal Media ordinal
   * @param mimeType MIME type
   */
  deleteForNote: (sdId: string, noteId: string, ordinal: number, mimeType: string): Promise<void> =>
    ipcRenderer.invoke('media:deleteForNote', sdId, noteId, ordinal, mimeType) as Promise<void>,

  /**
   * Delete media for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @param ordinal Media ordinal
   * @param mimeType MIME type
   */
  deleteForTask: (sdId: string, taskId: string, ordinal: number, mimeType: string): Promise<void> =>
    ipcRenderer.invoke('media:deleteForTask', sdId, taskId, ordinal, mimeType) as Promise<void>,

  /**
   * Get media by reference string
   * Supports both new format (notes_{noteId}_{ordinal}) and legacy format ({hash})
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
   * @returns Array of media references (e.g., ["notes_abc123_0", "notes_abc123_1"])
   */
  pickAndSaveForNote: (sdId: string, noteId: string): Promise<string[]> =>
    ipcRenderer.invoke('media:pickAndSaveForNote', sdId, noteId) as Promise<string[]>,

  /**
   * Open file picker and save selected images for a task
   * @param sdId Storage directory ID
   * @param taskId Task ID
   * @returns Array of media references (e.g., ["tasks_abc123_0", "tasks_abc123_1"])
   */
  pickAndSaveForTask: (sdId: string, taskId: string): Promise<string[]> =>
    ipcRenderer.invoke('media:pickAndSaveForTask', sdId, taskId) as Promise<string[]>,
};
