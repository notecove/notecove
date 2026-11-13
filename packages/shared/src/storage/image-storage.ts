/**
 * Image storage layer
 * Handles file operations for images stored in sync directories
 *
 * @see plans/add-images/PLAN-PHASE-1.md
 */

import type { FileSystemAdapter } from './types.js';
import type { SyncDirectoryStructure } from './sd-structure.js';

/**
 * Hash image content using SHA-256 and return first 128 bits as hex string
 *
 * This creates a content-addressable ID for images:
 * - Same content always produces same ID (deduplication)
 * - 128 bits provides sufficient collision resistance
 *   (Collision probability: ~1 in 2^128 ≈ 3.4×10^38, effectively impossible)
 * - 32-char hex format is distinct from UUID format (36 chars with dashes)
 * - Shorter than full SHA-256 (64 chars) for storage efficiency
 *
 * @param data Image binary data
 * @returns 32-character lowercase hex string (128 bits)
 */
export async function hashImageContent(data: Uint8Array): Promise<string> {
  // Verify Web Crypto API is available
  if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') {
    throw new Error(
      'Web Crypto API (crypto.subtle) is not available. ' +
        'This requires Node.js ≥15.0.0 or modern Electron.'
    );
  }

  // Ensure data is properly typed for Web Crypto API
  // Use buffer.slice to create a proper ArrayBuffer (not SharedArrayBuffer)
  const hashBuffer = await crypto.subtle.digest(
    'SHA-256',
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  );
  const hashArray = new Uint8Array(hashBuffer);
  // Use first 16 bytes (128 bits) as hex string
  return Array.from(hashArray.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Supported image MIME types and their file extensions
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

/**
 * Result of saving an image
 */
export interface SaveImageResult {
  imageId: string;
  filename: string;
}

/**
 * Image file information
 */
export interface ImageInfo {
  filename: string;
  size: number;
}

/**
 * Result of discovering an image on disk
 * Used for registering synced images that exist on disk but not in database
 */
export interface DiscoveredImage {
  filename: string;
  mimeType: string;
  size: number;
}

/**
 * Attachment metadata stored alongside attachment files
 */
export interface AttachmentMetadata {
  filename: string; // Original filename (e.g., "screenshot.png")
  mimeType: string; // MIME type
  size: number; // File size in bytes
  created: number; // Creation timestamp (Unix milliseconds)
}

/**
 * Attachment information (metadata + ordinal)
 */
export interface AttachmentInfo extends AttachmentMetadata {
  ordinal: number; // Ordinal number (0, 1, 2, ...)
  extension: string; // File extension (e.g., "png")
}

/**
 * Item type for attachments
 */
export type ItemType = 'note' | 'task';

/**
 * Parsed image filename
 */
export interface ParsedImageFilename {
  imageId: string;
  extension: string;
  mimeType: string;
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
 * Validate an image ID format
 * Accepts both EntityId format (old images) and hex format (new content-addressed images)
 *
 * @param id The image ID to validate
 * @returns true if valid, false otherwise
 *
 * Valid formats:
 * - EntityId: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx (36 chars with dashes)
 * - Hex: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (32 chars, no dashes)
 */
export function isValidImageId(id: string): boolean {
  // EntityId format (old images) - 36 chars with dashes
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // Hex format (new images after Phase 4) - 32 chars, no dashes
  const hexRegex = /^[0-9a-f]{32}$/i;
  return uuidRegex.test(id) || hexRegex.test(id);
}

/** Supported image extensions for discovery */
const SUPPORTED_EXTENSIONS = Object.keys(EXTENSION_TO_MIME);

/**
 * ImageStorage class
 * Handles file operations for images in sync directories
 */
export class ImageStorage {
  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly sdStructure: SyncDirectoryStructure
  ) {}

  /**
   * Get the media directory path
   */
  getMediaPath(): string {
    return this.sdStructure.getMediaPath();
  }

  /**
   * Get the full path for an image file
   * @param imageId The image ID (EntityId)
   * @param mimeType The MIME type of the image
   * @throws Error if MIME type is not supported
   */
  getImagePath(imageId: string, mimeType: string): string {
    const extension = ImageStorage.getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported image MIME type: ${mimeType}`);
    }
    return this.fs.joinPath(this.getMediaPath(), `${imageId}.${extension}`);
  }

  /**
   * Get file extension for a MIME type
   * @returns Extension (without dot) or null if unsupported
   */
  static getExtensionFromMimeType(mimeType: string): string | null {
    return MIME_TO_EXTENSION[mimeType] || null;
  }

  /**
   * Get MIME type for a file extension
   * @param extension Extension (without dot, case-insensitive)
   * @returns MIME type or null if unsupported
   */
  static getMimeTypeFromExtension(extension: string): string | null {
    return EXTENSION_TO_MIME[extension.toLowerCase()] || null;
  }

  /**
   * Check if a MIME type is supported
   */
  static isSupportedMimeType(mimeType: string): boolean {
    return mimeType in MIME_TO_EXTENSION;
  }

  /**
   * Parse an image filename to extract ID, extension, and MIME type
   * @param filename Filename (e.g., "abc123.png")
   * @returns Parsed info or null if invalid
   */
  static parseImageFilename(filename: string): ParsedImageFilename | null {
    const lastDotIndex = filename.lastIndexOf('.');
    if (lastDotIndex === -1) {
      return null;
    }

    const extension = filename.slice(lastDotIndex + 1).toLowerCase();
    const mimeType = ImageStorage.getMimeTypeFromExtension(extension);
    if (!mimeType) {
      return null;
    }

    const imageId = filename.slice(0, lastDotIndex);
    return {
      imageId,
      extension,
      mimeType,
    };
  }

  /**
   * Initialize the media directory if it doesn't exist
   */
  async initializeMediaDir(): Promise<void> {
    await this.fs.mkdir(this.getMediaPath());
  }

  /**
   * Save an image to the media directory
   *
   * Uses content-addressable storage: the imageId is derived from the content hash,
   * providing automatic deduplication. Saving the same image twice returns the same
   * imageId without writing a duplicate file.
   *
   * @param data Image binary data (must be non-empty)
   * @param mimeType MIME type of the image
   * @param imageId Optional custom image ID (hash generated if not provided)
   * @returns The imageId and filename
   * @throws Error if MIME type is not supported, data is empty, or imageId is invalid
   */
  async saveImage(data: Uint8Array, mimeType: string, imageId?: string): Promise<SaveImageResult> {
    if (!ImageStorage.isSupportedMimeType(mimeType)) {
      throw new Error(`Unsupported image MIME type: ${mimeType}`);
    }

    // Validate non-empty data
    if (data.length === 0) {
      throw new Error('Cannot save empty image data');
    }

    // Validate custom ID if provided (security: prevent path traversal)
    if (imageId !== undefined && !isValidImageId(imageId)) {
      throw new Error(`Invalid imageId format: ${imageId}`);
    }

    // Use provided ID or compute content hash for deduplication
    const id = imageId || (await hashImageContent(data));
    const extension = ImageStorage.getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported image MIME type: ${mimeType}`);
    }
    const filename = `${id}.${extension}`;
    const filePath = this.getImagePath(id, mimeType);

    // Check if file already exists (dedup)
    const exists = await this.fs.exists(filePath);
    if (exists) {
      // Image already saved, return existing info
      return {
        imageId: id,
        filename,
      };
    }

    // Ensure media directory exists
    await this.initializeMediaDir();

    // Write the image file
    await this.fs.writeFile(filePath, data);

    return {
      imageId: id,
      filename,
    };
  }

  /**
   * Read an image from the media directory
   * @param imageId The image ID
   * @param mimeType The MIME type (needed to determine file extension)
   * @returns Image data or null if not found
   */
  async readImage(imageId: string, mimeType: string): Promise<Uint8Array | null> {
    try {
      const filePath = this.getImagePath(imageId, mimeType);
      return await this.fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  /**
   * Delete an image from the media directory
   * @param imageId The image ID
   * @param mimeType The MIME type (needed to determine file extension)
   */
  async deleteImage(imageId: string, mimeType: string): Promise<void> {
    try {
      const filePath = this.getImagePath(imageId, mimeType);
      await this.fs.deleteFile(filePath);
    } catch {
      // Ignore errors if file doesn't exist
    }
  }

  /**
   * Check if an image exists in the media directory
   * @param imageId The image ID
   * @param mimeType The MIME type (needed to determine file extension)
   */
  async imageExists(imageId: string, mimeType: string): Promise<boolean> {
    const filePath = this.getImagePath(imageId, mimeType);
    return this.fs.exists(filePath);
  }

  /**
   * List all image filenames in the media directory
   * @returns Array of filenames (e.g., ["abc123.png", "def456.jpg"])
   */
  async listImages(): Promise<string[]> {
    const mediaPath = this.getMediaPath();
    const exists = await this.fs.exists(mediaPath);
    if (!exists) {
      return [];
    }

    const files = await this.fs.listFiles(mediaPath);
    // Filter to only include supported image files
    return files.filter((f) => ImageStorage.parseImageFilename(f) !== null);
  }

  /**
   * Get information about an image
   * @param imageId The image ID
   * @param mimeType The MIME type (needed to determine file extension)
   * @returns Image info or null if not found
   */
  async getImageInfo(imageId: string, mimeType: string): Promise<ImageInfo | null> {
    const exists = await this.imageExists(imageId, mimeType);
    if (!exists) {
      return null;
    }

    const filePath = this.getImagePath(imageId, mimeType);
    const stats = await this.fs.stat(filePath);
    const extension = ImageStorage.getExtensionFromMimeType(mimeType);
    if (!extension) {
      throw new Error(`Unsupported image MIME type: ${mimeType}`);
    }

    return {
      filename: `${imageId}.${extension}`,
      size: stats.size,
    };
  }

  /**
   * Discover an image on disk by scanning for files matching the imageId
   *
   * This is used to find synced images that exist on disk but aren't registered
   * in the database. It scans the media directory for any file matching
   * {imageId}.{extension} where extension is a supported image type.
   *
   * @param imageId The image ID to look for (EntityId or hex format)
   * @returns Discovered image info or null if not found
   *
   * Security: Validates imageId format to prevent path traversal attacks
   */
  async discoverImageOnDisk(imageId: string): Promise<DiscoveredImage | null> {
    // Security: Validate imageId format to prevent path traversal
    if (!isValidImageId(imageId)) {
      console.warn(`[ImageStorage] Invalid imageId format rejected: ${imageId}`);
      return null;
    }

    const mediaPath = this.getMediaPath();

    // Check if media directory exists
    const mediaExists = await this.fs.exists(mediaPath);
    if (!mediaExists) {
      return null;
    }

    // Try each supported extension
    for (const ext of SUPPORTED_EXTENSIONS) {
      const filename = `${imageId}.${ext}`;
      const filePath = this.fs.joinPath(mediaPath, filename);

      try {
        const exists = await this.fs.exists(filePath);
        if (exists) {
          const stats = await this.fs.stat(filePath);
          const mimeType = ImageStorage.getMimeTypeFromExtension(ext);
          if (mimeType) {
            return {
              filename,
              mimeType,
              size: stats.size,
            };
          }
        }
      } catch {
        // Continue trying other extensions
        continue;
      }
    }

    return null;
  }

  // ============================================================================
  // Ordinal-Based Attachment Methods (New Storage Format v2)
  // ============================================================================

  /**
   * Get the attachments directory path for an item
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID (note ID or task ID)
   * @returns Path to attachments directory
   */
  getAttachmentsPath(itemType: ItemType, itemId: string): string {
    if (itemType === 'note') {
      const notePaths = this.sdStructure.getNotePaths(itemId);
      return this.fs.joinPath(notePaths.root, 'attachments');
    } else {
      const taskPaths = this.sdStructure.getTaskPaths(itemId);
      return this.fs.joinPath(taskPaths.root, 'attachments');
    }
  }

  /**
   * Get the file path for an attachment
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal (0, 1, 2, ...)
   * @param extension File extension (without dot)
   * @returns Path to attachment file
   */
  getAttachmentPath(
    itemType: ItemType,
    itemId: string,
    ordinal: number,
    extension: string
  ): string {
    const attachmentsDir = this.getAttachmentsPath(itemType, itemId);
    return this.fs.joinPath(attachmentsDir, `${ordinal}.${extension}`);
  }

  /**
   * Get the file path for an attachment metadata file
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal (0, 1, 2, ...)
   * @returns Path to metadata file
   */
  getAttachmentMetadataPath(itemType: ItemType, itemId: string, ordinal: number): string {
    const attachmentsDir = this.getAttachmentsPath(itemType, itemId);
    return this.fs.joinPath(attachmentsDir, `${ordinal}.meta.json`);
  }

  /**
   * Initialize the attachments directory for an item
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   */
  async initializeAttachmentsDir(itemType: ItemType, itemId: string): Promise<void> {
    const attachmentsDir = this.getAttachmentsPath(itemType, itemId);
    await this.fs.mkdir(attachmentsDir);
  }

  /**
   * Save an attachment with ordinal-based naming
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal (0, 1, 2, ...)
   * @param data Binary data
   * @param metadata Attachment metadata
   * @throws Error if MIME type is not supported or data is empty
   */
  async saveAttachment(
    itemType: ItemType,
    itemId: string,
    ordinal: number,
    data: Uint8Array,
    metadata: AttachmentMetadata
  ): Promise<void> {
    if (!ImageStorage.isSupportedMimeType(metadata.mimeType)) {
      throw new Error(`Unsupported MIME type: ${metadata.mimeType}`);
    }

    if (data.length === 0) {
      throw new Error('Cannot save empty attachment data');
    }

    const extension = ImageStorage.getExtensionFromMimeType(metadata.mimeType);
    if (!extension) {
      throw new Error(`Unsupported MIME type: ${metadata.mimeType}`);
    }

    // Ensure attachments directory exists
    await this.initializeAttachmentsDir(itemType, itemId);

    // Write attachment file
    const filePath = this.getAttachmentPath(itemType, itemId, ordinal, extension);
    await this.fs.writeFile(filePath, data);

    // Write metadata file
    const metadataPath = this.getAttachmentMetadataPath(itemType, itemId, ordinal);
    const metadataJson = JSON.stringify(metadata, null, 2);
    await this.fs.writeFile(metadataPath, new TextEncoder().encode(metadataJson));
  }

  /**
   * Read an attachment
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal
   * @param extension File extension (without dot)
   * @returns Binary data or null if not found
   */
  async readAttachment(
    itemType: ItemType,
    itemId: string,
    ordinal: number,
    extension: string
  ): Promise<Uint8Array | null> {
    try {
      const filePath = this.getAttachmentPath(itemType, itemId, ordinal, extension);
      return await this.fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  /**
   * Read attachment metadata
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal
   * @returns Metadata or null if not found
   */
  async readAttachmentMetadata(
    itemType: ItemType,
    itemId: string,
    ordinal: number
  ): Promise<AttachmentMetadata | null> {
    try {
      const metadataPath = this.getAttachmentMetadataPath(itemType, itemId, ordinal);
      const data = await this.fs.readFile(metadataPath);
      const json = new TextDecoder().decode(data);
      return JSON.parse(json) as AttachmentMetadata;
    } catch {
      return null;
    }
  }

  /**
   * Delete an attachment and its metadata
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal
   * @param extension File extension (without dot)
   */
  async deleteAttachment(
    itemType: ItemType,
    itemId: string,
    ordinal: number,
    extension: string
  ): Promise<void> {
    try {
      const filePath = this.getAttachmentPath(itemType, itemId, ordinal, extension);
      await this.fs.deleteFile(filePath);
    } catch {
      // Ignore errors if file doesn't exist
    }

    try {
      const metadataPath = this.getAttachmentMetadataPath(itemType, itemId, ordinal);
      await this.fs.deleteFile(metadataPath);
    } catch {
      // Ignore errors if file doesn't exist
    }
  }

  /**
   * List all attachments for an item
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @returns Array of attachment info
   */
  async listAttachments(itemType: ItemType, itemId: string): Promise<AttachmentInfo[]> {
    const attachmentsDir = this.getAttachmentsPath(itemType, itemId);
    const exists = await this.fs.exists(attachmentsDir);
    if (!exists) {
      return [];
    }

    const files = await this.fs.listFiles(attachmentsDir);
    const attachments: AttachmentInfo[] = [];

    // Group files by ordinal
    const ordinalMap = new Map<number, { file?: string; meta?: AttachmentMetadata }>();

    for (const file of files) {
      if (file.endsWith('.meta.json')) {
        // Metadata file
        const ordinal = parseInt(file.replace('.meta.json', ''), 10);
        if (isNaN(ordinal)) continue;

        const metadata = await this.readAttachmentMetadata(itemType, itemId, ordinal);
        if (!metadata) continue;

        const entry = ordinalMap.get(ordinal) || {};
        entry.meta = metadata;
        ordinalMap.set(ordinal, entry);
      } else {
        // Attachment file
        const parsed = ImageStorage.parseImageFilename(file);
        if (!parsed) continue;

        const ordinal = parseInt(parsed.imageId, 10);
        if (isNaN(ordinal)) continue;

        const entry = ordinalMap.get(ordinal) || {};
        entry.file = file;
        ordinalMap.set(ordinal, entry);
      }
    }

    // Build attachment info list
    for (const [ordinal, entry] of ordinalMap.entries()) {
      if (!entry.meta || !entry.file) {
        // Skip incomplete entries (missing metadata or file)
        continue;
      }

      const extension = entry.file.split('.').pop() ?? '';
      attachments.push({
        ordinal,
        extension,
        ...entry.meta,
      });
    }

    // Sort by ordinal
    attachments.sort((a, b) => a.ordinal - b.ordinal);

    return attachments;
  }

  /**
   * Check if an attachment exists
   * @param itemType The item type ('note' or 'task')
   * @param itemId The item ID
   * @param ordinal The attachment ordinal
   * @param extension File extension (without dot)
   * @returns True if attachment exists
   */
  async attachmentExists(
    itemType: ItemType,
    itemId: string,
    ordinal: number,
    extension: string
  ): Promise<boolean> {
    const filePath = this.getAttachmentPath(itemType, itemId, ordinal, extension);
    return this.fs.exists(filePath);
  }
}
