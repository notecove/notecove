/**
 * SnapshotReader - Snapshot file reader
 *
 * Provides static methods for reading and listing .snapshot files.
 * Implements the snapshot selection algorithm (most recent complete snapshot).
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-non-null-assertion */
// Non-null assertions required for desktop's noUncheckedIndexedAccess

import { parseSnapshotFile, readSnapshotHeader, type VectorClockEntry } from './binary-format.js';
import type { FileSystemAdapter } from './types.js';

/** Information about a snapshot file */
export interface SnapshotFileInfo {
  /** Filename only (not full path) */
  filename: string;
  /** Full path to the file */
  path: string;
  /** Profile ID extracted from filename (null for old format) */
  profileId: string | null;
  /** Instance ID extracted from filename */
  instanceId: string;
  /** Creation timestamp extracted from filename */
  timestamp: number;
  /** File size in bytes */
  size: number;
}

/** Options for snapshot reading */
export interface SnapshotReadOptions {
  /** Decompression function - when provided, decompresses zstd snapshots */
  decompress?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** Parsed snapshot content */
export interface SnapshotContent {
  /** Format version */
  version: number;
  /** Whether snapshot write completed successfully */
  complete: boolean;
  /** Vector clock entries */
  vectorClock: VectorClockEntry[];
  /** Yjs document state */
  documentState: Uint8Array;
}

export class SnapshotReader {
  /**
   * List all .snapshot files in a directory, sorted by timestamp descending (newest first).
   * Supports both old format ({instanceId}_{timestamp}.snapshot) and
   * new format ({profileId}.{instanceId}.{timestamp}.snapshot.zst).
   *
   * @param snapshotDir - Directory to scan
   * @param fs - File system adapter
   * @returns Array of snapshot file info, sorted by timestamp descending
   */
  static async listSnapshotFiles(
    snapshotDir: string,
    fs: FileSystemAdapter
  ): Promise<SnapshotFileInfo[]> {
    let files: string[];
    try {
      files = await fs.listFiles(snapshotDir);
    } catch {
      return [];
    }

    const snapshotFiles: SnapshotFileInfo[] = [];

    for (const filename of files) {
      let profileId: string | null = null;
      let instanceId: string;
      let timestamp: number;

      // Try new format first: {profileId}.{instanceId}.{timestamp}.snapshot.zst
      if (filename.endsWith('.snapshot.zst')) {
        const newMatch = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (newMatch) {
          profileId = newMatch[1]!;
          instanceId = newMatch[2]!;
          timestamp = parseInt(newMatch[3]!, 10);
        } else {
          continue;
        }
      }
      // Try old format: {instanceId}_{timestamp}.snapshot
      else if (filename.endsWith('.snapshot')) {
        const oldMatch = filename.match(/^(.+)_(\d+)\.snapshot$/);
        if (oldMatch) {
          instanceId = oldMatch[1]!;
          timestamp = parseInt(oldMatch[2]!, 10);
        } else {
          continue;
        }
      } else {
        continue;
      }

      const path = fs.joinPath(snapshotDir, filename);
      let size: number;
      try {
        const stat = await fs.stat(path);
        size = stat.size;
      } catch {
        // File may have been deleted
        continue;
      }

      snapshotFiles.push({
        filename,
        path,
        profileId,
        instanceId,
        timestamp,
        size,
      });
    }

    // Sort by timestamp descending (newest first)
    snapshotFiles.sort((a, b) => b.timestamp - a.timestamp);

    return snapshotFiles;
  }

  /**
   * Find the best snapshot to use (most recent complete snapshot).
   *
   * Algorithm:
   * 1. List all snapshot files, sorted by timestamp descending
   * 2. For each snapshot (newest first):
   *    - Check if complete (status = 0x01)
   *    - If complete, return it
   *    - If incomplete, skip to next
   * 3. Return null if no complete snapshots found
   *
   * @param snapshotDir - Directory to scan
   * @param fs - File system adapter
   * @returns Best snapshot info or null if none available
   */
  static async findBestSnapshot(
    snapshotDir: string,
    fs: FileSystemAdapter,
    options?: SnapshotReadOptions
  ): Promise<SnapshotFileInfo | null> {
    const files = await this.listSnapshotFiles(snapshotDir, fs);

    for (const file of files) {
      const isComplete = await this.isComplete(file.path, fs, options);
      if (isComplete) {
        return file;
      }
    }

    return null;
  }

  /**
   * Read and parse a snapshot file.
   * Supports both compressed (.snapshot.zst) and uncompressed (.snapshot) files.
   *
   * @param filePath - Path to the snapshot file
   * @param fs - File system adapter
   * @param options - Optional settings (decompress for zstd)
   * @returns Parsed snapshot content
   */
  static async readSnapshot(
    filePath: string,
    fs: FileSystemAdapter,
    options?: SnapshotReadOptions
  ): Promise<SnapshotContent> {
    let buffer = await fs.readFile(filePath);

    // Check if data is zstd compressed (magic: 0x28, 0xB5, 0x2F, 0xFD)
    const isCompressed =
      buffer.length >= 4 &&
      buffer[0] === 0x28 &&
      buffer[1] === 0xb5 &&
      buffer[2] === 0x2f &&
      buffer[3] === 0xfd;

    // Decompress if needed
    if (isCompressed && options?.decompress) {
      buffer = await options.decompress(buffer);
    }

    return parseSnapshotFile(buffer);
  }

  /**
   * Check if a snapshot file is complete (status = 0x01).
   *
   * @param filePath - Path to the snapshot file
   * @param fs - File system adapter
   * @returns True if snapshot is complete
   */
  static async isComplete(
    filePath: string,
    fs: FileSystemAdapter,
    options?: SnapshotReadOptions
  ): Promise<boolean> {
    let buffer = await fs.readFile(filePath);

    // Check if data is zstd compressed (magic: 0x28, 0xB5, 0x2F, 0xFD)
    const isCompressed =
      buffer.length >= 4 &&
      buffer[0] === 0x28 &&
      buffer[1] === 0xb5 &&
      buffer[2] === 0x2f &&
      buffer[3] === 0xfd;

    if (isCompressed) {
      if (!options?.decompress) {
        return false; // Can't read compressed snapshot without decompressor
      }
      buffer = await options.decompress(buffer);
    }

    const header = readSnapshotHeader(buffer);
    return header.valid && header.complete;
  }
}
