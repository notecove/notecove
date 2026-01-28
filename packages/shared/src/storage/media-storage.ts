/**
 * Media storage layer
 * Handles file operations for media stored in sync directories
 *
 * Storage structure (Phase 8: Base32 attachment IDs):
 * - Notes: {SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.{ext}
 * - Tasks: {SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.{ext}
 * - Metadata: {attachmentId}.meta.json with {"filename": "photo.jpg"}
 *
 * Attachment IDs are 26-character Crockford base32 for concurrency safety.
 * Legacy ordinal-based attachments (0, 1, 2...) are read-only supported.
 *
 * Legacy format (read-only support):
 * - Ordinal-based: {SD}/notes/{first}/{second}/{noteId}/attachments/{ordinal}.{ext}
 * - Pre-Phase 19.5: {SD}/media/notes/{first}/{second}/{noteId}/{ordinal}.{ext}
 * - Hash-based: {SD}/media/{hash}.{ext} (content-addressable by SHA-256 hash)
 *
 * @see plans/storage-tenets-audit/PLAN-PHASE-8.md
 * @see plans/separate-task-storage/PLAN.md Phase 19.5
 */

import type { FileSystemAdapter } from './types.js';
import type { SyncDirectoryStructure } from './sd-structure.js';
import { getShardedPath } from '../utils/sharding.js';
import { generateBase32Id } from '../utils/id-generation.js';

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
 * Phase 8: attachmentId is now a 26-char base32 ID instead of ordinal
 */
export interface SaveMediaResult {
  /** The attachment ID (26-char base32 for new, ordinal string for legacy) */
  attachmentId: string;
  filename: string;
  metadataFilename: string;
  /** @deprecated Use attachmentId instead. Kept for backward compatibility. */
  ordinal: number;
}

/**
 * Media file information
 * Phase 8: attachmentId replaces ordinal as primary identifier
 */
export interface MediaInfo {
  /** The attachment ID (26-char base32 or ordinal string) */
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  metadata: MediaMetadata | null;
  /** @deprecated Use attachmentId instead. Kept for backward compatibility. */
  ordinal: number;
}

/**
 * Result of discovering media on disk (for synced files)
 * Phase 8: attachmentId replaces ordinal as primary identifier
 */
export interface DiscoveredMedia {
  /** The attachment ID (26-char base32 or ordinal string) */
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  /** @deprecated Use attachmentId instead. Kept for backward compatibility. */
  ordinal: number;
}

/**
 * Check if an attachment ID is an ordinal (legacy format)
 * Ordinals are numeric strings like "0", "1", "42"
 */
export function isOrdinalAttachmentId(id: string): boolean {
  return /^\d+$/.test(id);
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
   * @param attachmentId The attachment ID (base32 or ordinal string)
   * @param mimeType The MIME type of the media
   */
  getMediaFilePath(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number,
    mimeType: string
  ): string {
    const extension = getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }
    const itemPath = this.getItemMediaPath(itemType, itemId);
    return this.fs.joinPath(itemPath, `${attachmentId}.${extension}`);
  }

  /**
   * Get the full path for a media metadata file
   */
  getMediaMetadataPath(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number
  ): string {
    const itemPath = this.getItemMediaPath(itemType, itemId);
    return this.fs.joinPath(itemPath, `${attachmentId}.meta.json`);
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
   * Phase 8: New attachments use 26-char Crockford base32 IDs for concurrency safety.
   * Ordinals are no longer auto-generated; if you need ordinal compatibility,
   * pass an explicit attachmentId.
   *
   * @param itemType 'note' or 'task'
   * @param itemId The note or task ID
   * @param data Media binary data
   * @param mimeType MIME type of the media
   * @param originalFilename Original filename from user
   * @param attachmentId Optional specific attachment ID (generates base32 if not provided)
   * @returns The attachment ID and filenames
   */
  async saveMedia(
    itemType: MediaItemType,
    itemId: string,
    data: Uint8Array,
    mimeType: string,
    originalFilename: string,
    attachmentId?: string
  ): Promise<SaveMediaResult> {
    if (!isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }

    if (data.length === 0) {
      throw new Error('Cannot save empty media data');
    }

    // Ensure directory exists
    await this.initializeItemMediaDir(itemType, itemId);

    // Generate base32 ID if not provided (Phase 8: no more ordinals for new saves)
    const actualAttachmentId = attachmentId ?? generateBase32Id();

    // Get paths
    const extension = getExtensionFromMimeType(mimeType)!;
    const filename = `${actualAttachmentId}.${extension}`;
    const metadataFilename = `${actualAttachmentId}.meta.json`;
    const filePath = this.getMediaFilePath(itemType, itemId, actualAttachmentId, mimeType);
    const metadataPath = this.getMediaMetadataPath(itemType, itemId, actualAttachmentId);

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

    // Compute legacy ordinal for backward compatibility
    // For base32 IDs, use -1 to indicate "no ordinal"
    const ordinal = isOrdinalAttachmentId(actualAttachmentId)
      ? parseInt(actualAttachmentId, 10)
      : -1;

    return {
      attachmentId: actualAttachmentId,
      ordinal,
      filename,
      metadataFilename,
    };
  }

  /**
   * Read media from the media directory
   * @param attachmentId The attachment ID (base32 or ordinal string)
   * @returns Media data or null if not found
   */
  async readMedia(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<Uint8Array | null> {
    try {
      const filePath = this.getMediaFilePath(itemType, itemId, attachmentId, mimeType);
      return await this.fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  /**
   * Read media metadata
   * @param attachmentId The attachment ID (base32 or ordinal string)
   * @returns Metadata or null if not found
   */
  async readMediaMetadata(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number
  ): Promise<MediaMetadata | null> {
    try {
      const metadataPath = this.getMediaMetadataPath(itemType, itemId, attachmentId);
      const data = await this.fs.readFile(metadataPath);
      const json = new TextDecoder().decode(data);
      return JSON.parse(json) as MediaMetadata;
    } catch {
      return null;
    }
  }

  /**
   * Delete media (both file and metadata)
   * @param attachmentId The attachment ID (base32 or ordinal string)
   */
  async deleteMedia(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<void> {
    try {
      const filePath = this.getMediaFilePath(itemType, itemId, attachmentId, mimeType);
      await this.fs.deleteFile(filePath);
    } catch {
      // Ignore errors if file doesn't exist
    }

    try {
      const metadataPath = this.getMediaMetadataPath(itemType, itemId, attachmentId);
      await this.fs.deleteFile(metadataPath);
    } catch {
      // Ignore errors if file doesn't exist
    }
  }

  /**
   * Check if media exists
   * @param attachmentId The attachment ID (base32 or ordinal string)
   */
  async mediaExists(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number,
    mimeType: string
  ): Promise<boolean> {
    const filePath = this.getMediaFilePath(itemType, itemId, attachmentId, mimeType);
    return this.fs.exists(filePath);
  }

  /**
   * List all media for an item
   * Phase 8: Supports both base32 IDs and legacy ordinals
   * @returns Array of media info (base32 IDs sorted alphabetically, then ordinals numerically)
   */
  async listMedia(itemType: MediaItemType, itemId: string): Promise<MediaInfo[]> {
    const itemPath = this.getItemMediaPath(itemType, itemId);

    const exists = await this.fs.exists(itemPath);
    if (!exists) {
      return [];
    }

    const files = await this.fs.listFiles(itemPath);
    const mediaMap = new Map<string, { filename: string; mimeType: string }>();

    // First pass: collect all media files (both base32 IDs and ordinals)
    for (const file of files) {
      // Skip metadata files
      if (file.endsWith('.meta.json')) {
        continue;
      }

      const dotIndex = file.lastIndexOf('.');
      if (dotIndex === -1) continue;

      const attachmentId = file.slice(0, dotIndex);
      const extension = file.slice(dotIndex + 1).toLowerCase();
      const mimeType = getMimeTypeFromExtension(extension);

      if (mimeType) {
        // Accept both base32 IDs and ordinals
        mediaMap.set(attachmentId, { filename: file, mimeType });
      }
    }

    // Build result with metadata
    const result: MediaInfo[] = [];

    for (const [attachmentId, { filename, mimeType }] of mediaMap.entries()) {
      const filePath = this.fs.joinPath(itemPath, filename);
      const stats = await this.fs.stat(filePath);
      const metadata = await this.readMediaMetadata(itemType, itemId, attachmentId);

      // Compute legacy ordinal for backward compatibility
      const ordinal = isOrdinalAttachmentId(attachmentId) ? parseInt(attachmentId, 10) : -1;

      result.push({
        attachmentId,
        ordinal,
        filename,
        mimeType,
        size: stats.size,
        metadata,
      });
    }

    // Sort: ordinals first (numerically), then base32 IDs (alphabetically)
    result.sort((a, b) => {
      const aIsOrdinal = isOrdinalAttachmentId(a.attachmentId);
      const bIsOrdinal = isOrdinalAttachmentId(b.attachmentId);

      if (aIsOrdinal && bIsOrdinal) {
        return a.ordinal - b.ordinal;
      }
      if (aIsOrdinal && !bIsOrdinal) {
        return -1; // Ordinals come first
      }
      if (!aIsOrdinal && bIsOrdinal) {
        return 1;
      }
      // Both are base32 IDs, sort alphabetically
      return a.attachmentId.localeCompare(b.attachmentId);
    });

    return result;
  }

  /**
   * Discover media on disk by attachment ID
   * Used for registering synced media that exists on disk
   * Phase 8: Supports both base32 IDs and legacy ordinals
   * @param attachmentId The attachment ID (base32 or ordinal string/number)
   */
  async discoverMediaOnDisk(
    itemType: MediaItemType,
    itemId: string,
    attachmentId: string | number
  ): Promise<DiscoveredMedia | null> {
    const itemPath = this.getItemMediaPath(itemType, itemId);

    const pathExists = await this.fs.exists(itemPath);
    if (!pathExists) {
      return null;
    }

    const attachmentIdStr = String(attachmentId);

    // Try each supported extension
    for (const ext of SUPPORTED_EXTENSIONS) {
      const filename = `${attachmentIdStr}.${ext}`;
      const filePath = this.fs.joinPath(itemPath, filename);

      try {
        const exists = await this.fs.exists(filePath);
        if (exists) {
          const stats = await this.fs.stat(filePath);
          const mimeType = getMimeTypeFromExtension(ext)!;

          // Compute legacy ordinal for backward compatibility
          const ordinal = isOrdinalAttachmentId(attachmentIdStr)
            ? parseInt(attachmentIdStr, 10)
            : -1;

          return {
            attachmentId: attachmentIdStr,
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
