/**
 * Attachment types and interfaces for NoteCove
 *
 * Supports images, PDFs, and videos as attachments to notes and tasks.
 * Storage is co-located with parent items in {SD}/notes/.../attachments/ or {SD}/tasks/.../attachments/
 *
 * @see ADR/storage/format-design.md for storage architecture
 * @see ADR/storage/supplemental.md for metadata format
 */

import { UUID } from './common';

/**
 * Attachment types supported by NoteCove
 */
export enum AttachmentType {
  Image = 'image',
  PDF = 'pdf',
  Video = 'video',
}

/**
 * Base attachment interface with common fields
 */
export interface BaseAttachment {
  /** Unique attachment ID (26-char Crockford base32) */
  id: string;

  /** Type of attachment */
  type: AttachmentType;

  /** Original filename */
  filename: string;

  /** MIME type */
  mimeType: string;

  /** File size in bytes */
  size: number;

  /** Content hash (SHA-256 hex) for integrity verification */
  hash?: string;

  /** Path to thumbnail file relative to attachment (e.g., "{attachmentId}_thumb.jpg") */
  thumbnailPath?: string;

  /** Creation timestamp (Unix milliseconds) */
  created: number;

  /** Storage directory ID */
  sdId: string;

  /** Soft deletion timestamp (Unix milliseconds), null if not deleted */
  deletedAt?: number | null;
}

/**
 * Image attachment
 */
export interface ImageAttachment extends BaseAttachment {
  type: AttachmentType.Image;

  /** Image width in pixels */
  width?: number;

  /** Image height in pixels */
  height?: number;
}

/**
 * PDF attachment
 */
export interface PDFAttachment extends BaseAttachment {
  type: AttachmentType.PDF;

  /** Number of pages in the PDF */
  pageCount?: number;

  /** PDF title from metadata */
  title?: string;

  /** PDF author from metadata */
  author?: string;
}

/**
 * Video attachment
 */
export interface VideoAttachment extends BaseAttachment {
  type: AttachmentType.Video;

  /** Video width in pixels */
  width?: number;

  /** Video height in pixels */
  height?: number;

  /** Video duration in seconds */
  duration?: number;

  /** Video codec (e.g., "h264", "vp9") */
  codec?: string;
}

/**
 * Union type for all attachment types
 */
export type Attachment = ImageAttachment | PDFAttachment | VideoAttachment;

/**
 * MIME type to attachment type mapping
 */
export const MIME_TYPE_TO_ATTACHMENT_TYPE: Record<string, AttachmentType> = {
  // Images
  'image/jpeg': AttachmentType.Image,
  'image/jpg': AttachmentType.Image,
  'image/png': AttachmentType.Image,
  'image/gif': AttachmentType.Image,
  'image/webp': AttachmentType.Image,
  'image/svg+xml': AttachmentType.Image,
  'image/heic': AttachmentType.Image,
  'image/heif': AttachmentType.Image,

  // PDFs
  'application/pdf': AttachmentType.PDF,

  // Videos
  'video/mp4': AttachmentType.Video,
  'video/webm': AttachmentType.Video,
  'video/quicktime': AttachmentType.Video,
};

/**
 * Attachment type to supported MIME types mapping
 */
export const ATTACHMENT_TYPE_TO_MIME_TYPES: Record<AttachmentType, string[]> = {
  [AttachmentType.Image]: [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'image/heic',
    'image/heif',
  ],
  [AttachmentType.PDF]: ['application/pdf'],
  [AttachmentType.Video]: ['video/mp4', 'video/webm', 'video/quicktime'],
};

/**
 * File extension to MIME type mapping
 */
export const EXTENSION_TO_MIME_TYPE: Record<string, string> = {
  // Images
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.heic': 'image/heic',
  '.heif': 'image/heif',

  // PDFs
  '.pdf': 'application/pdf',

  // Videos
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

/**
 * MIME type to file extension mapping
 */
export const MIME_TYPE_TO_EXTENSION: Record<string, string> = {
  // Images
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/heic': '.heic',
  'image/heif': '.heif',

  // PDFs
  'application/pdf': '.pdf',

  // Videos
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

/**
 * Supported file extensions per attachment type
 */
export const SUPPORTED_EXTENSIONS: Record<AttachmentType, string[]> = {
  [AttachmentType.Image]: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.heic', '.heif'],
  [AttachmentType.PDF]: ['.pdf'],
  [AttachmentType.Video]: ['.mp4', '.webm', '.mov'],
};

/**
 * Type guard to check if an attachment is an image
 */
export function isImageAttachment(attachment: Attachment): attachment is ImageAttachment {
  return attachment.type === AttachmentType.Image;
}

/**
 * Type guard to check if an attachment is a PDF
 */
export function isPDFAttachment(attachment: Attachment): attachment is PDFAttachment {
  return attachment.type === AttachmentType.PDF;
}

/**
 * Type guard to check if an attachment is a video
 */
export function isVideoAttachment(attachment: Attachment): attachment is VideoAttachment {
  return attachment.type === AttachmentType.Video;
}

/**
 * Get attachment type from MIME type
 */
export function getAttachmentTypeFromMimeType(mimeType: string): AttachmentType | null {
  return MIME_TYPE_TO_ATTACHMENT_TYPE[mimeType] ?? null;
}

/**
 * Get attachment type from file extension
 */
export function getAttachmentTypeFromExtension(extension: string): AttachmentType | null {
  const mimeType = EXTENSION_TO_MIME_TYPE[extension.toLowerCase()];
  return mimeType ? getAttachmentTypeFromMimeType(mimeType) : null;
}

/**
 * Check if a MIME type is supported
 */
export function isSupportedMimeType(mimeType: string): boolean {
  return mimeType in MIME_TYPE_TO_ATTACHMENT_TYPE;
}

/**
 * Check if a file extension is supported
 */
export function isSupportedExtension(extension: string): boolean {
  return extension.toLowerCase() in EXTENSION_TO_MIME_TYPE;
}

/**
 * Get file extension from MIME type
 */
export function getExtensionFromMimeType(mimeType: string): string | null {
  return MIME_TYPE_TO_EXTENSION[mimeType] ?? null;
}

/**
 * Get MIME type from file extension
 */
export function getMimeTypeFromExtension(extension: string): string | null {
  return EXTENSION_TO_MIME_TYPE[extension.toLowerCase()] ?? null;
}
