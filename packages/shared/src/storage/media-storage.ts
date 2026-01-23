/**
 * Media storage layer
 * Handles file operations for media stored in sync directories
 *
 * Storage structure (Phase 19.5: Co-located with items):
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{ordinal}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{ordinal}.{ext}
 * - Metadata: {ordinal}.meta.json with {"filename": "photo.jpg"}
 *
 * Legacy format (read-only support):
 * - {SD}/media/notes/{first}/{second}/{noteId}/{ordinal}.{ext} (pre-Phase 19.5)
 * - {SD}/media/tasks/{first}/{second}/{taskId}/{ordinal}.{ext} (pre-Phase 19.5)
 * - {SD}/media/{hash}.{ext} (content-addressable by SHA-256 hash, oldest format)
 *
 * @see plans/separate-task-storage/PLAN.md Phase 19.5
 */

import type { FileSystemAdapter } from './types.js';
import type { SyncDirectoryStructure } from './sd-structure.js';
import { getShardedPath } from '../utils/sharding.js';

/**
 * Item types that can have media attached
 */
export type MediaItemType = 'note' | 'task';

/**
 * Supported media MIME types and their file extensions
 */
const MIME_TO_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const EXTENSION_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
};

/** Supported media extensions for discovery */
const SUPPORTED_EXTENSIONS = Object.keys(EXTENSION_TO_MIME);

/**
 * Media metadata stored in .meta.json files
 */
export interface MediaMetadata {
  filename: string; // Changed from originalFilename in Phase 19.5
  mimeType: string;
  size: number;
  created: number; // Changed from createdAt in Phase 19.5
}

/**
 * Result of saving media
 */
export interface SaveMediaResult {
  ordinal: number;
  filename: string;
  metadataFilename: string;
}

/**
 * Media file information
 */
export interface MediaInfo {
  ordinal: number;
  filename: string;
  mimeType: string;
  size: number;
  metadata: MediaMetadata | null;
}

/**
 * Result of discovering media on disk (for synced files)
 */
export interface DiscoveredMedia {
  ordinal: number;
  filename: string;
  mimeType: string;
  size: number;
}

/**
 * Legacy image ID format validation
 * Accepts both UUID format (old images) and hex format (new content-addressed images)
 */
export function isValidLegacyMediaId(id: string): boolean {
  // UUID format (old images) - 36 chars with dashes
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // Hex format (content-addressed images) - 32 chars, no dashes
  const hexRegex = /^[0-9a-f]{32}$/i;
  return uuidRegex.test(id) || hexRegex.test(id);
}

/**
 * Get MIME type for a file extension
 * @param extension Extension (without dot, case-insensitive)
 * @returns MIME type or null if unsupported
 */
export function getMimeTypeFromExtension(extension: string): string | null {
  return EXTENSION_TO_MIME[extension.toLowerCase()] || null;
}

/**
 * Check if a MIME type is supported
 */
export function isSupportedMimeType(mimeType: string): boolean {
  return mimeType in MIME_TO_EXTENSION;
}

/**
 * Get file extension for a MIME type
 * @returns Extension (without dot) or null if unsupported
 */
export function getExtensionFromMimeType(mimeType: string): string | null {
  return MIME_TO_EXTENSION[mimeType] || null;
}

/**
 * MediaStorage class
 * Handles file operations for media in sync directories
 */
export class MediaStorage {
  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly sdStructure: SyncDirectoryStructure
  ) {}

  /**
   * Get the base media directory path
   */
  getMediaBasePath(): string {
    return this.sdStructure.getMediaPath();
  }

  /**
   * Get the sharded media directory path for an item
   * @param itemType 'note' or 'task'
   * @param itemId The note or task ID
   * @returns Path like {SD}/notes/a/b/abc123/attachments/ (co-located with item)
   */
  getItemMediaPath(itemType: MediaItemType, itemId: string): string {
    // Phase 19.5: Co-located attachments within item directory
    const baseDir = `${itemType}s`; // 'notes' or 'tasks'
    const shardedRelative = getShardedPath(baseDir, itemId);
    // getShardedPath returns 'notes/a/b/abc123/'
    // Append 'attachments' subdirectory for co-location
    const sdRoot = this.sdStructure.getPaths().root;
    const itemDir = this.fs.joinPath(sdRoot, shardedRelative.slice(0, -1));
    return this.fs.joinPath(itemDir, 'attachments');
  }

  /**
   * Get the full path for a media file
   * @param itemType 'note' or 'task'
   * @param itemId The note or task ID
   * @param ordinal The ordinal number (0, 1, 2, ...)
   * @param mimeType The MIME type of the media
   */
  getMediaFilePath(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number,
    mimeType: string
  ): string {
    const extension = getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }
    const itemPath = this.getItemMediaPath(itemType, itemId);
    return this.fs.joinPath(itemPath, `${ordinal}.${extension}`);
  }

  /**
   * Get the full path for a media metadata file
   */
  getMediaMetadataPath(itemType: MediaItemType, itemId: string, ordinal: number): string {
    const itemPath = this.getItemMediaPath(itemType, itemId);
    return this.fs.joinPath(itemPath, `${ordinal}.meta.json`);
  }

  /**
   * Get file extension for a MIME type
   */
  static getExtensionFromMimeType(mimeType: string): string | null {
    return getExtensionFromMimeType(mimeType);
  }

  /**
   * Get MIME type for a file extension
   */
  static getMimeTypeFromExtension(extension: string): string | null {
    return getMimeTypeFromExtension(extension);
  }

  /**
   * Check if a MIME type is supported
   */
  static isSupportedMimeType(mimeType: string): boolean {
    return isSupportedMimeType(mimeType);
  }

  /**
   * Initialize the media directory for an item
   */
  async initializeItemMediaDir(itemType: MediaItemType, itemId: string): Promise<void> {
    const itemPath = this.getItemMediaPath(itemType, itemId);
    await this.fs.mkdir(itemPath);
  }

  /**
   * Get the next available ordinal for an item
   * Scans existing files and returns max + 1 (or 0 if no files exist)
   */
  async getNextOrdinal(itemType: MediaItemType, itemId: string): Promise<number> {
    const itemPath = this.getItemMediaPath(itemType, itemId);

    const exists = await this.fs.exists(itemPath);
    if (!exists) {
      return 0;
    }

    const files = await this.fs.listFiles(itemPath);
    let maxOrdinal = -1;

    for (const file of files) {
      // Skip metadata files
      if (file.endsWith('.meta.json')) {
        continue;
      }

      // Parse ordinal from filename like "0.png", "1.jpg"
      const dotIndex = file.lastIndexOf('.');
      if (dotIndex === -1) continue;

      const ordinalStr = file.slice(0, dotIndex);
      const ordinal = parseInt(ordinalStr, 10);
      if (!isNaN(ordinal) && ordinal > maxOrdinal) {
        maxOrdinal = ordinal;
      }
    }

    return maxOrdinal + 1;
  }

  /**
   * Save media to the media directory
   *
   * @param itemType 'note' or 'task'
   * @param itemId The note or task ID
   * @param data Media binary data
   * @param mimeType MIME type of the media
   * @param originalFilename Original filename from user
   * @param ordinal Optional specific ordinal (auto-assigned if not provided)
   * @returns The ordinal and filenames
   */
  async saveMedia(
    itemType: MediaItemType,
    itemId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string,
    ordinal?: number
  ): Promise<SaveMediaResult> {
    if (!isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }

    if (data.length === 0) {
      throw new Error('Cannot save empty media data');
    }

    // Ensure directory exists
    await this.initializeItemMediaDir(itemType, itemId);

    // Determine ordinal
    const actualOrdinal = ordinal ?? (await this.getNextOrdinal(itemType, itemId));

    // Get paths
    const extension = getExtensionFromMimeType(mimeType)!;
    const filename = `${actualOrdinal}.${extension}`;
    const metadataFilename = `${actualOrdinal}.meta.json`;
    const filePath = this.getMediaFilePath(itemType, itemId, actualOrdinal, mimeType);
    const metadataPath = this.getMediaMetadataPath(itemType, itemId, actualOrdinal);

    // Write media file
    await this.fs.writeFile(filePath, data);

    // Write metadata file
    const metadata: MediaMetadata = {
      filename: originalFilename,
      mimeType,
      size: data.length,
      created: Date.now(),
    };
    const metadataJson = JSON.stringify(metadata, null, 2);
    await this.fs.writeFile(metadataPath, new TextEncoder().encode(metadataJson));

    return {
      ordinal: actualOrdinal,
      filename,
      metadataFilename,
    };
  }

  /**
   * Read media from the media directory
   * @returns Media data or null if not found
   */
  async readMedia(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number,
    mimeType: string
  ): Promise<Uint8Array | null> {
    try {
      const filePath = this.getMediaFilePath(itemType, itemId, ordinal, mimeType);
      return await this.fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  /**
   * Read media metadata
   * @returns Metadata or null if not found
   */
  async readMediaMetadata(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number
  ): Promise<MediaMetadata | null> {
    try {
      const metadataPath = this.getMediaMetadataPath(itemType, itemId, ordinal);
      const data = await this.fs.readFile(metadataPath);
      const json = new TextDecoder().decode(data);
      return JSON.parse(json) as MediaMetadata;
    } catch {
      return null;
    }
  }

  /**
   * Delete media (both file and metadata)
   */
  async deleteMedia(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number,
    mimeType: string
  ): Promise<void> {
    try {
      const filePath = this.getMediaFilePath(itemType, itemId, ordinal, mimeType);
      await this.fs.deleteFile(filePath);
    } catch {
      // Ignore errors if file doesn't exist
    }

    try {
      const metadataPath = this.getMediaMetadataPath(itemType, itemId, ordinal);
      await this.fs.deleteFile(metadataPath);
    } catch {
      // Ignore errors if file doesn't exist
    }
  }

  /**
   * Check if media exists
   */
  async mediaExists(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number,
    mimeType: string
  ): Promise<boolean> {
    const filePath = this.getMediaFilePath(itemType, itemId, ordinal, mimeType);
    return this.fs.exists(filePath);
  }

  /**
   * List all media for an item
   * @returns Array of media info sorted by ordinal
   */
  async listMedia(itemType: MediaItemType, itemId: string): Promise<MediaInfo[]> {
    const itemPath = this.getItemMediaPath(itemType, itemId);

    const exists = await this.fs.exists(itemPath);
    if (!exists) {
      return [];
    }

    const files = await this.fs.listFiles(itemPath);
    const mediaMap = new Map<number, { filename: string; mimeType: string }>();

    // First pass: collect all media files
    for (const file of files) {
      // Skip metadata files
      if (file.endsWith('.meta.json')) {
        continue;
      }

      const dotIndex = file.lastIndexOf('.');
      if (dotIndex === -1) continue;

      const ordinalStr = file.slice(0, dotIndex);
      const extension = file.slice(dotIndex + 1).toLowerCase();
      const ordinal = parseInt(ordinalStr, 10);
      const mimeType = getMimeTypeFromExtension(extension);

      if (!isNaN(ordinal) && mimeType) {
        mediaMap.set(ordinal, { filename: file, mimeType });
      }
    }

    // Build result with metadata
    const result: MediaInfo[] = [];

    for (const [ordinal, { filename, mimeType }] of mediaMap.entries()) {
      const filePath = this.fs.joinPath(itemPath, filename);
      const stats = await this.fs.stat(filePath);
      const metadata = await this.readMediaMetadata(itemType, itemId, ordinal);

      result.push({
        ordinal,
        filename,
        mimeType,
        size: stats.size,
        metadata,
      });
    }

    // Sort by ordinal
    result.sort((a, b) => a.ordinal - b.ordinal);

    return result;
  }

  /**
   * Discover media on disk by ordinal
   * Used for registering synced media that exists on disk
   */
  async discoverMediaOnDisk(
    itemType: MediaItemType,
    itemId: string,
    ordinal: number
  ): Promise<DiscoveredMedia | null> {
    const itemPath = this.getItemMediaPath(itemType, itemId);

    const pathExists = await this.fs.exists(itemPath);
    if (!pathExists) {
      return null;
    }

    // Try each supported extension
    for (const ext of SUPPORTED_EXTENSIONS) {
      const filename = `${ordinal}.${ext}`;
      const filePath = this.fs.joinPath(itemPath, filename);

      try {
        const exists = await this.fs.exists(filePath);
        if (exists) {
          const stats = await this.fs.stat(filePath);
          const mimeType = getMimeTypeFromExtension(ext)!;

          return {
            ordinal,
            filename,
            mimeType,
            size: stats.size,
          };
        }
      } catch {
        continue;
      }
    }

    return null;
  }

  // ============================================================
  // Legacy Support: Hash-based media (read-only)
  // ============================================================

  /**
   * Get the path to a legacy hash-based media file
   * Legacy format: {SD}/media/{hash}.{ext}
   */
  getLegacyMediaPath(mediaId: string, mimeType: string): string {
    const extension = getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }
    const mediaBase = this.getMediaBasePath();
    return this.fs.joinPath(mediaBase, `${mediaId}.${extension}`);
  }

  /**
   * Read legacy hash-based media
   * @returns Media data or null if not found
   */
  async readLegacyMedia(mediaId: string, mimeType: string): Promise<Uint8Array | null> {
    if (!isValidLegacyMediaId(mediaId)) {
      return null;
    }

    try {
      const filePath = this.getLegacyMediaPath(mediaId, mimeType);
      return await this.fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  /**
   * Check if legacy hash-based media exists
   */
  async legacyMediaExists(mediaId: string, mimeType: string): Promise<boolean> {
    if (!isValidLegacyMediaId(mediaId)) {
      return false;
    }

    const filePath = this.getLegacyMediaPath(mediaId, mimeType);
    return this.fs.exists(filePath);
  }

  /**
   * Discover legacy media on disk by scanning for files matching the mediaId
   * Used for finding synced legacy images
   */
  async discoverLegacyMediaOnDisk(
    mediaId: string
  ): Promise<{ filename: string; mimeType: string; size: number } | null> {
    if (!isValidLegacyMediaId(mediaId)) {
      return null;
    }

    const mediaPath = this.getMediaBasePath();

    const pathExists = await this.fs.exists(mediaPath);
    if (!pathExists) {
      return null;
    }

    // Try each supported extension
    for (const ext of SUPPORTED_EXTENSIONS) {
      const filename = `${mediaId}.${ext}`;
      const filePath = this.fs.joinPath(mediaPath, filename);

      try {
        const exists = await this.fs.exists(filePath);
        if (exists) {
          const stats = await this.fs.stat(filePath);
          const mimeType = getMimeTypeFromExtension(ext)!;

          return {
            filename,
            mimeType,
            size: stats.size,
          };
        }
      } catch {
        continue;
      }
    }

    return null;
  }
}
