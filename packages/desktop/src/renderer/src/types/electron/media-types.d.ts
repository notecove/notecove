/**
 * Media and Image Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Image metadata
 */
export interface ImageMetadata {
  id: string;
  sdId: string;
  filename: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  size: number;
  created: number;
}

/**
 * Thumbnail info
 */
export interface ThumbnailInfo {
  path: string;
  format: 'jpeg' | 'png' | 'gif';
  width: number;
  height: number;
  size: number;
}

/**
 * Image copy result
 */
export interface ImageCopyResult {
  success: boolean;
  imageId: string;
  alreadyExists?: boolean;
  error?: string;
}

/**
 * Image storage stats
 */
export interface ImageStorageStats {
  totalSize: number;
  imageCount: number;
}

/**
 * Media save result (ordinal-based storage)
 */
export interface MediaSaveResult {
  ordinal: number;
  filename: string;
  metadataFilename: string;
  mediaRef: string;
}

/**
 * Media list item
 */
export interface MediaListItem {
  ordinal: number;
  filename: string;
  mimeType: string;
  size: number;
  metadata: MediaFileMetadata | null;
}

/**
 * Media file metadata
 */
export interface MediaFileMetadata {
  originalFilename: string;
  mimeType: string;
  size: number;
  createdAt: number;
}

/**
 * Media by reference result
 */
export interface MediaRefResult {
  dataUrl: string;
  mimeType: string;
  metadata: MediaFileMetadata | null;
}

/**
 * Image available event
 */
export interface ImageAvailableEvent {
  sdId: string;
  imageId: string;
  filename: string;
}
