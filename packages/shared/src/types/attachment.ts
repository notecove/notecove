/**
 * Attachment types and interfaces for NoteCove
 *
 * Supports images, PDFs, and videos as attachments to notes and tasks.
 * Storage is co-located with parent items in {SD}/notes/.../attachments/ or {SD}/tasks/.../attachments/
 *
 * @see ADR/storage/format-design.md for storage architecture
 * @see ADR/storage/supplemental.md for metadata format
 */

/**
 * Attachment types supported by NoteCove
 */
export enum AttachmentType {
  Image = 'image',
  PDF = 'pdf',
  Video = 'video',
  File = 'file',
}

/**
 * Base attachment interface with common fields
 */
interface BaseAttachment {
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
 * Generic file attachment (arbitrary file type stored as a downloadable block)
 */
export interface FileAttachment extends BaseAttachment {
  type: AttachmentType.File;
}

/**
 * Union type for all attachment types
 */
export type Attachment = ImageAttachment | PDFAttachment | VideoAttachment | FileAttachment;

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

  // Documents
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': AttachmentType.File,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template': AttachmentType.File,
  'application/msword': AttachmentType.File,
  'application/vnd.oasis.opendocument.text': AttachmentType.File,
  'application/rtf': AttachmentType.File,
  'text/rtf': AttachmentType.File,
  'application/vnd.apple.pages': AttachmentType.File,

  // Spreadsheets
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': AttachmentType.File,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.template': AttachmentType.File,
  'application/vnd.ms-excel': AttachmentType.File,
  'application/vnd.oasis.opendocument.spreadsheet': AttachmentType.File,
  'text/csv': AttachmentType.File,
  'application/vnd.apple.numbers': AttachmentType.File,

  // Presentations
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': AttachmentType.File,
  'application/vnd.openxmlformats-officedocument.presentationml.template': AttachmentType.File,
  'application/vnd.ms-powerpoint': AttachmentType.File,
  'application/vnd.oasis.opendocument.presentation': AttachmentType.File,
  'application/vnd.apple.keynote': AttachmentType.File,

  // Archives
  'application/zip': AttachmentType.File,
  'application/x-zip-compressed': AttachmentType.File,
  'application/x-tar': AttachmentType.File,
  'application/gzip': AttachmentType.File,
  'application/x-gzip': AttachmentType.File,
  'application/x-bzip2': AttachmentType.File,
  'application/x-7z-compressed': AttachmentType.File,
  'application/x-rar-compressed': AttachmentType.File,
  'application/vnd.rar': AttachmentType.File,

  // Text and code
  'text/plain': AttachmentType.File,
  'text/markdown': AttachmentType.File,
  'text/x-markdown': AttachmentType.File,
  'text/html': AttachmentType.File,
  'text/css': AttachmentType.File,
  'text/javascript': AttachmentType.File,
  'application/javascript': AttachmentType.File,
  'application/typescript': AttachmentType.File,
  'text/typescript': AttachmentType.File,
  'text/x-python': AttachmentType.File,
  'text/x-java-source': AttachmentType.File,
  'text/x-csrc': AttachmentType.File,
  'text/x-c++src': AttachmentType.File,
  'text/x-go': AttachmentType.File,
  'text/x-ruby': AttachmentType.File,
  'text/x-rust': AttachmentType.File,
  'application/json': AttachmentType.File,
  'application/xml': AttachmentType.File,
  'text/xml': AttachmentType.File,
  'application/x-yaml': AttachmentType.File,
  'text/yaml': AttachmentType.File,

  // Audio
  'audio/mpeg': AttachmentType.File,
  'audio/mp3': AttachmentType.File,
  'audio/wav': AttachmentType.File,
  'audio/x-wav': AttachmentType.File,
  'audio/aac': AttachmentType.File,
  'audio/ogg': AttachmentType.File,
  'audio/flac': AttachmentType.File,
  'audio/x-flac': AttachmentType.File,
  'audio/x-m4a': AttachmentType.File,
  'audio/mp4': AttachmentType.File,

  // Other common types
  'application/octet-stream': AttachmentType.File,
};

/**
 * Attachment type to supported MIME types mapping
 */
export const ATTACHMENT_TYPE_TO_MIME_TYPES: Record<AttachmentType, string[]> = {
  [AttachmentType.Image]: Object.entries(MIME_TYPE_TO_ATTACHMENT_TYPE)
    .filter(([, type]) => type === AttachmentType.Image)
    .map(([mime]) => mime),
  [AttachmentType.PDF]: Object.entries(MIME_TYPE_TO_ATTACHMENT_TYPE)
    .filter(([, type]) => type === AttachmentType.PDF)
    .map(([mime]) => mime),
  [AttachmentType.Video]: Object.entries(MIME_TYPE_TO_ATTACHMENT_TYPE)
    .filter(([, type]) => type === AttachmentType.Video)
    .map(([mime]) => mime),
  [AttachmentType.File]: Object.entries(MIME_TYPE_TO_ATTACHMENT_TYPE)
    .filter(([, type]) => type === AttachmentType.File)
    .map(([mime]) => mime),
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

  // Documents
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.dotx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  '.doc': 'application/msword',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.rtf': 'application/rtf',
  '.pages': 'application/vnd.apple.pages',

  // Spreadsheets
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xltx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
  '.xls': 'application/vnd.ms-excel',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.csv': 'text/csv',
  '.numbers': 'application/vnd.apple.numbers',

  // Presentations
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.potx': 'application/vnd.openxmlformats-officedocument.presentationml.template',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.key': 'application/vnd.apple.keynote',

  // Archives
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.tgz': 'application/gzip',
  '.bz2': 'application/x-bzip2',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',

  // Text and code
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.ts': 'application/typescript',
  '.tsx': 'application/typescript',
  '.py': 'text/x-python',
  '.java': 'text/x-java-source',
  '.c': 'text/x-csrc',
  '.cpp': 'text/x-c++src',
  '.cc': 'text/x-c++src',
  '.go': 'text/x-go',
  '.rb': 'text/x-ruby',
  '.rs': 'text/x-rust',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.yaml': 'application/x-yaml',
  '.yml': 'application/x-yaml',

  // Audio
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/x-m4a',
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

  // Documents
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template': '.dotx',
  'application/msword': '.doc',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/rtf': '.rtf',
  'text/rtf': '.rtf',
  'application/vnd.apple.pages': '.pages',

  // Spreadsheets
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.template': '.xltx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
  'text/csv': '.csv',
  'application/vnd.apple.numbers': '.numbers',

  // Presentations
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.openxmlformats-officedocument.presentationml.template': '.potx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'application/vnd.apple.keynote': '.key',

  // Archives
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/x-tar': '.tar',
  'application/gzip': '.gz',
  'application/x-gzip': '.gz',
  'application/x-bzip2': '.bz2',
  'application/x-7z-compressed': '.7z',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',

  // Text and code
  'text/plain': '.txt',
  'text/markdown': '.md',
  'text/x-markdown': '.md',
  'text/html': '.html',
  'text/css': '.css',
  'text/javascript': '.js',
  'application/javascript': '.js',
  'application/typescript': '.ts',
  'text/typescript': '.ts',
  'text/x-python': '.py',
  'text/x-java-source': '.java',
  'text/x-csrc': '.c',
  'text/x-c++src': '.cpp',
  'text/x-go': '.go',
  'text/x-ruby': '.rb',
  'text/x-rust': '.rs',
  'application/json': '.json',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'application/x-yaml': '.yaml',
  'text/yaml': '.yaml',

  // Audio
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
  'audio/x-m4a': '.m4a',
  'audio/mp4': '.m4a',

  // Generic binary
  'application/octet-stream': '.bin',
};

/**
 * Supported file extensions per attachment type
 */
export const SUPPORTED_EXTENSIONS: Record<AttachmentType, string[]> = {
  [AttachmentType.Image]: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.heic', '.heif'],
  [AttachmentType.PDF]: ['.pdf'],
  [AttachmentType.Video]: ['.mp4', '.webm', '.mov'],
  [AttachmentType.File]: Object.keys(EXTENSION_TO_MIME_TYPE).filter((ext) => {
    const mime = EXTENSION_TO_MIME_TYPE[ext];
    return mime !== undefined && MIME_TYPE_TO_ATTACHMENT_TYPE[mime] === AttachmentType.File;
  }),
};

/**
 * File extensions that are blocked for security reasons (executables, scripts, installers).
 * These will never be accepted as file attachments regardless of other settings.
 */
export const BLOCKED_EXTENSIONS: Set<string> = new Set([
  // Windows executables
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.scr',
  '.pif',
  // Shell scripts
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.command',
  // macOS application bundles and disk images
  '.app',
  '.dmg',
  '.pkg',
  // PowerShell
  '.ps1',
  '.psm1',
  '.psd1',
  // Windows scripting
  '.vbs',
  '.vbe',
  '.jse',
  // Windows installers
  '.msi',
  '.msix',
]);

/**
 * Icon categories for generic file attachments, used to pick an appropriate icon in UI.
 */
export type FileIconCategory =
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'audio'
  | 'text'
  | 'code'
  | 'generic';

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
 * Type guard to check if an attachment is a generic file
 */
export function isFileAttachment(attachment: Attachment): attachment is FileAttachment {
  return attachment.type === AttachmentType.File;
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

/**
 * Check if a file extension is blocked for security reasons.
 * Case-insensitive.
 */
export function isBlockedExtension(extension: string): boolean {
  return BLOCKED_EXTENSIONS.has(extension.toLowerCase());
}

/** MIME type prefix → FileIconCategory */
const MIME_PREFIX_TO_ICON_CATEGORY: Array<[string, FileIconCategory]> = [['audio/', 'audio']];

/** Exact MIME type → FileIconCategory */
const MIME_TO_ICON_CATEGORY: Record<string, FileIconCategory> = {
  // Documents
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template': 'document',
  'application/msword': 'document',
  'application/vnd.oasis.opendocument.text': 'document',
  'application/rtf': 'document',
  'text/rtf': 'document',
  'application/vnd.apple.pages': 'document',

  // Spreadsheets
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'spreadsheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.template': 'spreadsheet',
  'application/vnd.ms-excel': 'spreadsheet',
  'application/vnd.oasis.opendocument.spreadsheet': 'spreadsheet',
  'text/csv': 'spreadsheet',
  'application/vnd.apple.numbers': 'spreadsheet',

  // Presentations
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.template': 'presentation',
  'application/vnd.ms-powerpoint': 'presentation',
  'application/vnd.oasis.opendocument.presentation': 'presentation',
  'application/vnd.apple.keynote': 'presentation',

  // Archives
  'application/zip': 'archive',
  'application/x-zip-compressed': 'archive',
  'application/x-tar': 'archive',
  'application/gzip': 'archive',
  'application/x-gzip': 'archive',
  'application/x-bzip2': 'archive',
  'application/x-7z-compressed': 'archive',
  'application/x-rar-compressed': 'archive',
  'application/vnd.rar': 'archive',

  // Text
  'text/plain': 'text',
  'text/markdown': 'text',
  'text/x-markdown': 'text',

  // Code
  'text/html': 'code',
  'text/css': 'code',
  'text/javascript': 'code',
  'application/javascript': 'code',
  'application/typescript': 'code',
  'text/typescript': 'code',
  'text/x-python': 'code',
  'text/x-java-source': 'code',
  'text/x-csrc': 'code',
  'text/x-c++src': 'code',
  'text/x-go': 'code',
  'text/x-ruby': 'code',
  'text/x-rust': 'code',
  'application/json': 'code',
  'application/xml': 'code',
  'text/xml': 'code',
  'application/x-yaml': 'code',
  'text/yaml': 'code',
};

/**
 * Get the icon category for a file attachment based on its MIME type.
 * Used by UI components to pick an appropriate file type icon.
 */
export function getFileIconCategory(mimeType: string): FileIconCategory {
  // Exact match first
  const exact = MIME_TO_ICON_CATEGORY[mimeType];
  if (exact !== undefined) return exact;

  // Prefix match (e.g. audio/*)
  for (const [prefix, category] of MIME_PREFIX_TO_ICON_CATEGORY) {
    if (mimeType.startsWith(prefix)) return category;
  }

  return 'generic';
}
