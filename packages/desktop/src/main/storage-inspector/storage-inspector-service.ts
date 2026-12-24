/**
 * Storage Inspector Service
 *
 * Service for reading and parsing storage directory contents.
 * Provides tree structure listing and file reading capabilities
 * for the Storage Inspector UI.
 */

import { ImageStorage, isValidImageId, type FileSystemAdapter } from '@notecove/shared';
import { VIRTUAL_FOLDERS_DIR_NAME, DELETED_DIR_NAME } from '@shared/storage/sd-structure';
import { NCE1_MAGIC, NCE1_VERSION, decodeHeader, scanFrames } from '@shared/crypto/nce1';
import type { RawAccess } from './raw-access';
import {
  parseCrdtLogWithOffsets,
  parseSnapshotWithOffsets,
  type ParsedCrdtLogResult,
  type ParsedSnapshotResult,
} from './binary-parser';

/**
 * File type detected from path and content
 */
export type InspectorFileType =
  'crdtlog' | 'snapshot' | 'activity' | 'profile' | 'image' | 'identity' | 'directory' | 'unknown';

/**
 * Tree node representing a file or directory in the SD
 */
export interface SDTreeNode {
  name: string;
  path: string;
  type: InspectorFileType;
  size?: number;
  modified?: Date;
  children?: SDTreeNode[];
  /** Inside a locked encrypted SD: `size` is the on-disk (ciphertext) size */
  locked?: boolean;
}

/**
 * Result of listing SD contents
 */
export interface SDContentsResult {
  root: string;
  children: SDTreeNode[];
  error?: string;
}

/**
 * Result of reading a file
 */
export interface FileEncryptionInfo {
  /** The SD is locked, so `data` is empty and sizes below are physical only */
  locked: boolean;
  version: number;
  /** Content key id, hex */
  keyId: string;
  /** Bytes on disk */
  physicalSize: number;
  /** Plaintext bytes in all complete frames */
  logicalSize: number;
  frameCount: number;
  /** Bytes follow the last complete frame (an interrupted write) */
  torn: boolean;
}

export interface FileInfoResult {
  path: string;
  type: InspectorFileType;
  size: number;
  modified: Date;
  data: Uint8Array;
  error?: string;
  /** Present for NCE1-encrypted files */
  encryption?: FileEncryptionInfo;
}

/**
 * Result of parsing a file for hex viewer display
 */
export interface ParsedFileResult {
  type: InspectorFileType;
  crdtLog?: ParsedCrdtLogResult;
  snapshot?: ParsedSnapshotResult;
  error?: string;
}

/**
 * Image on disk but not in database
 */
interface DiskOnlyImage {
  imageId: string;
  filename: string;
  size: number;
}

/**
 * Image in database but not on disk
 */
interface DbOnlyImage {
  imageId: string;
  filename: string;
  mimeType: string;
  size: number;
}

/**
 * Image sync status for a storage directory
 */
interface ImageSyncStatus {
  onDiskCount: number;
  onDiskTotalSize: number;
  inDatabaseCount: number;
  onDiskNotInDb: DiskOnlyImage[];
  inDbNotOnDisk: DbOnlyImage[];
}

/**
 * Minimal database interface needed for image sync status
 */
interface ImageDatabase {
  getImagesBySd(sdId: string): Promise<
    {
      id: string;
      filename: string;
      mimeType: string;
      size: number;
    }[]
  >;
}

/**
 * Service for inspecting storage directory contents
 */
export class StorageInspectorService {
  constructor(
    private fs: FileSystemAdapter,
    private raw?: RawAccess
  ) {}

  private hasNce1Magic(bytes: Uint8Array): boolean {
    return bytes.length >= NCE1_MAGIC.length && NCE1_MAGIC.every((b, i) => bytes[i] === b);
  }

  private describeEncryption(bytes: Uint8Array, locked: boolean): FileEncryptionInfo {
    const header = decodeHeader(bytes);
    const scan = scanFrames(bytes);
    return {
      locked,
      version: NCE1_VERSION,
      keyId: Buffer.from(header.keyId).toString('hex'),
      physicalSize: bytes.length,
      logicalSize: scan.logicalSize,
      frameCount: scan.frames.length,
      torn: scan.torn,
    };
  }

  /**
   * List all contents of a storage directory as a tree structure
   */
  async listSDContents(sdPath: string): Promise<SDContentsResult> {
    try {
      // Check if SD exists
      if (!(await this.fs.exists(sdPath))) {
        return {
          root: sdPath,
          children: [],
          error: `Storage directory does not exist: ${sdPath}`,
        };
      }

      const children: SDTreeNode[] = [];

      // Read top-level directories and files
      const topLevelItems = [
        'notes',
        'tasks',
        'folders',
        'projects',
        'references',
        'channels',
        VIRTUAL_FOLDERS_DIR_NAME,
        'activity',
        'profiles',
        DELETED_DIR_NAME,
        'media',
        'SD_ID',
        'SD_VERSION',
      ];

      for (const item of topLevelItems) {
        const itemPath = this.fs.joinPath(sdPath, item);
        if (await this.fs.exists(itemPath)) {
          const node = await this.buildTreeNode(sdPath, item);
          if (node) {
            children.push(node);
          }
        }
      }

      return { root: sdPath, children };
    } catch (error) {
      return {
        root: sdPath,
        children: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Build a tree node for a file or directory
   */
  private async buildTreeNode(sdPath: string, relativePath: string): Promise<SDTreeNode | null> {
    const fullPath = this.fs.joinPath(sdPath, relativePath);
    // joinPath yields native separators, so split on both (backslashes on Windows)
    const name = relativePath.split(/[\\/]/).pop() ?? relativePath;

    try {
      let stats: { isDirectory?: boolean; size: number; mtimeMs: number };
      let locked = false;
      try {
        stats = await this.fs.stat(fullPath);
      } catch (error) {
        // A locked SD cannot report logical sizes; list it by what is on disk instead
        if (!this.raw || (error as Error).name !== 'SdLockedError') throw error;
        const rawStats = await this.raw.stat(fullPath);
        stats = rawStats;
        locked = true;
      }

      if (stats.isDirectory) {
        const children = await this.buildDirectoryChildren(sdPath, relativePath);
        return {
          name,
          path: relativePath,
          type: 'directory',
          children,
        };
      } else {
        const type = this.detectFileType(relativePath);
        return {
          name,
          path: relativePath,
          type,
          size: stats.size,
          modified: new Date(stats.mtimeMs),
          ...(locked ? { locked: true } : {}),
        };
      }
    } catch (error: unknown) {
      console.error(`[StorageInspector] Error reading ${fullPath}:`, error);
      return null;
    }
  }

  /**
   * Build children for a directory node
   */
  private async buildDirectoryChildren(
    sdPath: string,
    relativePath: string
  ): Promise<SDTreeNode[]> {
    const fullPath = this.fs.joinPath(sdPath, relativePath);
    const children: SDTreeNode[] = [];

    try {
      const items = await this.fs.listFiles(fullPath);

      for (const item of items) {
        const childRelativePath = this.fs.joinPath(relativePath, item);
        const node = await this.buildTreeNode(sdPath, childRelativePath);
        if (node) {
          children.push(node);
        }
      }

      // Sort: directories first, then files, alphabetically
      children.sort((a, b) => {
        if (a.type === 'directory' && b.type !== 'directory') return -1;
        if (a.type !== 'directory' && b.type === 'directory') return 1;
        return a.name.localeCompare(b.name);
      });
    } catch (error: unknown) {
      console.error(`[StorageInspector] Error listing ${fullPath}:`, error);
    }

    return children;
  }

  /**
   * Read file info including metadata and raw bytes
   */
  async readFileInfo(sdPath: string, relativePath: string): Promise<FileInfoResult> {
    const fullPath = this.fs.joinPath(sdPath, relativePath);

    try {
      // Check if file exists
      if (!(await this.fs.exists(fullPath))) {
        return {
          path: fullPath,
          type: 'unknown',
          size: 0,
          modified: new Date(),
          data: new Uint8Array(),
          error: `File not found: ${fullPath}`,
        };
      }

      const type = this.detectFileType(relativePath);

      // On disk, an NCE1 file is ciphertext; describe that layer without needing the key
      let encryption: FileEncryptionInfo | undefined;
      const sdState = this.raw?.state(fullPath) ?? null;
      if (this.raw && sdState !== null) {
        const rawBytes = await this.raw.readFile(fullPath);
        if (this.hasNce1Magic(rawBytes)) {
          encryption = this.describeEncryption(rawBytes, sdState === 'locked');
          if (sdState === 'locked') {
            const rawStats = await this.raw.stat(fullPath);
            return {
              path: fullPath,
              type,
              size: rawStats.size,
              modified: new Date(rawStats.mtimeMs),
              data: new Uint8Array(),
              error: 'This storage directory is locked. Unlock it to view the contents.',
              encryption,
            };
          }
        }
      }

      const stats = await this.fs.stat(fullPath);
      const data = await this.fs.readFile(fullPath);

      return {
        path: fullPath,
        type,
        size: stats.size,
        modified: new Date(stats.mtimeMs),
        data: data instanceof Uint8Array ? data : new Uint8Array(data),
        ...(encryption ? { encryption } : {}),
      };
    } catch (error) {
      return {
        path: fullPath,
        type: 'unknown',
        size: 0,
        modified: new Date(),
        data: new Uint8Array(),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Detect file type from path
   */
  private detectFileType(relativePath: string): InspectorFileType {
    const name = relativePath.split(/[\\/]/).pop() ?? relativePath;
    const lowerPath = relativePath.toLowerCase();

    // Identity files
    if (name === 'SD_ID' || name === 'SD_VERSION') {
      return 'identity';
    }

    // CRDT log files
    if (lowerPath.endsWith('.crdtlog')) {
      return 'crdtlog';
    }

    // Snapshot files
    if (lowerPath.endsWith('.snapshot')) {
      return 'snapshot';
    }

    // Activity logs (matches 'activity/foo.log' or 'bar/activity/foo.log')
    if (
      (lowerPath.startsWith('activity/') || lowerPath.includes('/activity/')) &&
      lowerPath.endsWith('.log')
    ) {
      return 'activity';
    }

    // Profile files (matches 'profiles/foo.json' or 'bar/profiles/foo.json')
    if (
      (lowerPath.startsWith('profiles/') || lowerPath.includes('/profiles/')) &&
      lowerPath.endsWith('.json')
    ) {
      return 'profile';
    }

    // Image files (matches 'media/foo.png' or 'bar/media/foo.png')
    if (lowerPath.startsWith('media/') || lowerPath.includes('/media/')) {
      const ext = name.split('.').pop()?.toLowerCase();
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic'].includes(ext ?? '')) {
        return 'image';
      }
    }

    return 'unknown';
  }

  /**
   * Parse a binary file and return structured data with byte offsets
   * for hex viewer color coding
   */
  parseFile(data: Uint8Array, type: InspectorFileType): ParsedFileResult {
    try {
      switch (type) {
        case 'crdtlog':
          return {
            type,
            crdtLog: parseCrdtLogWithOffsets(data),
          };

        case 'snapshot':
          return {
            type,
            snapshot: parseSnapshotWithOffsets(data),
          };

        // Activity logs and profiles can be added later
        default:
          return { type };
      }
    } catch (error) {
      return {
        type,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Get image sync status for a storage directory
   *
   * Compares images on disk with images in database to find discrepancies.
   * Useful for debugging sync issues.
   */
  async getImageSyncStatus(
    sdPath: string,
    sdId: string,
    database: ImageDatabase
  ): Promise<ImageSyncStatus> {
    const mediaDir = this.fs.joinPath(sdPath, 'media');

    // Get images from database
    const dbImages = await database.getImagesBySd(sdId);
    const dbImageIds = new Set(dbImages.map((img) => img.id));

    // Get images on disk (single scan)
    const onDiskNotInDb: DiskOnlyImage[] = [];
    const allDiskImageIds = new Set<string>();
    let onDiskTotalSize = 0;

    // Check if media directory exists
    if (await this.fs.exists(mediaDir)) {
      try {
        const files = await this.fs.listFiles(mediaDir);

        for (const filename of files) {
          const parsed = ImageStorage.parseImageFilename(filename);
          if (!parsed) continue;

          const { imageId } = parsed;
          if (!isValidImageId(imageId)) continue;

          // Track this image ID
          allDiskImageIds.add(imageId);

          // Get file size
          const filePath = this.fs.joinPath(mediaDir, filename);
          try {
            const stats = await this.fs.stat(filePath);
            const size = stats.size;
            onDiskTotalSize += size;

            // Check if this image is in the database
            if (!dbImageIds.has(imageId)) {
              onDiskNotInDb.push({ imageId, filename, size });
            }
          } catch {
            // File may have been deleted, skip
          }
        }
      } catch {
        // Media directory may not be readable
      }
    }

    // Find images in DB but not on disk
    const inDbNotOnDisk: DbOnlyImage[] = dbImages
      .filter((img) => !allDiskImageIds.has(img.id))
      .map((img) => ({
        imageId: img.id,
        filename: img.filename,
        mimeType: img.mimeType,
        size: img.size,
      }));

    return {
      onDiskCount: allDiskImageIds.size,
      onDiskTotalSize,
      inDatabaseCount: dbImages.length,
      onDiskNotInDb,
      inDbNotOnDisk,
    };
  }
}
