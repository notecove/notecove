/**
 * LogReader - CRDT log file reader
 *
 * Provides static methods for reading and listing .crdtlog files.
 * Supports both compressed (.crdtlog.zst) and uncompressed (.crdtlog) files.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-non-null-assertion */
// Non-null assertions required for desktop's noUncheckedIndexedAccess

import { readLogHeader, readLogRecord, LOG_HEADER_SIZE } from './binary-format.js';
import type { FileSystemAdapter } from './types.js';

/** Options for reading log files */
export interface LogReadOptions {
  /** Decompression function for .crdtlog.zst files */
  decompress?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** Information about a log file */
export interface LogFileInfo {
  /** Filename only (not full path) */
  filename: string;
  /** Full path to the file */
  path: string;
  /** Profile ID extracted from filename (null for old format files) */
  profileId: string | null;
  /** Instance ID extracted from filename */
  instanceId: string;
  /** Creation timestamp extracted from filename */
  timestamp: number;
  /** File size in bytes */
  size: number;
}

/** Record read from a log file with position metadata */
export interface LogRecordWithOffset {
  /** Unix milliseconds when change was made */
  timestamp: number;
  /** Per-instance sequence number */
  sequence: number;
  /** Raw Yjs update data */
  data: Uint8Array;
  /** Byte offset where this record starts in the file */
  offset: number;
  /** Total bytes consumed for this record (use offset + bytesRead for next record position) */
  bytesRead: number;
}

export class LogReader {
  /**
   * List all .crdtlog and .crdtlog.zst files in a directory, sorted by timestamp.
   *
   * @param logDir - Directory to scan
   * @param fs - File system adapter
   * @returns Array of log file info, sorted by timestamp ascending
   */
  static async listLogFiles(logDir: string, fs: FileSystemAdapter): Promise<LogFileInfo[]> {
    let files: string[];
    try {
      files = await fs.listFiles(logDir);
    } catch {
      return [];
    }

    const logFiles: LogFileInfo[] = [];

    for (const filename of files) {
      // Check for both compressed (.crdtlog.zst) and uncompressed (.crdtlog) files
      const isCompressed = filename.endsWith('.crdtlog.zst');
      const isUncompressed = filename.endsWith('.crdtlog') && !isCompressed;

      if (!isCompressed && !isUncompressed) continue;

      let profileId: string | null = null;
      let instanceId: string;
      let timestamp: number;

      if (isCompressed) {
        // Compressed format: {profileId}.{instanceId}.{timestamp}.crdtlog.zst
        const compressedMatch = filename.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog\.zst$/);
        if (compressedMatch) {
          profileId = compressedMatch[1]!;
          instanceId = compressedMatch[2]!;
          timestamp = parseInt(compressedMatch[3]!, 10);
        } else {
          continue; // Invalid compressed filename format
        }
      } else {
        // Try new . format first: {profileId}.{instanceId}.{timestamp}.crdtlog
        // This format uses . as delimiter since profileId/instanceId can contain underscores (base64url)
        const dotMatch = filename.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
        if (dotMatch) {
          profileId = dotMatch[1]!;
          instanceId = dotMatch[2]!;
          timestamp = parseInt(dotMatch[3]!, 10);
        } else {
          // Try old _ format: {profileId}_{instanceId}_{timestamp}.crdtlog
          const underscoreMatch = filename.match(/^(.+)_(.+)_(\d+)\.crdtlog$/);
          if (underscoreMatch) {
            profileId = underscoreMatch[1]!;
            instanceId = underscoreMatch[2]!;
            timestamp = parseInt(underscoreMatch[3]!, 10);
          } else {
            // Try legacy format: {instanceId}_{timestamp}.crdtlog
            const legacyMatch = filename.match(/^(.+)_(\d+)\.crdtlog$/);
            if (!legacyMatch) continue;
            instanceId = legacyMatch[1]!;
            timestamp = parseInt(legacyMatch[2]!, 10);
          }
        }
      }

      const path = fs.joinPath(logDir, filename);
      let size: number;
      try {
        const stat = await fs.stat(path);
        size = stat.size;
      } catch {
        // File may have been deleted
        continue;
      }

      logFiles.push({
        filename,
        path,
        profileId,
        instanceId,
        timestamp,
        size,
      });
    }

    // Sort by timestamp ascending
    logFiles.sort((a, b) => a.timestamp - b.timestamp);

    return logFiles;
  }

  /**
   * Read records from a log file as an async generator.
   * Supports both compressed (.crdtlog.zst) and uncompressed (.crdtlog) files.
   *
   * @param filePath - Path to the log file
   * @param fs - File system adapter
   * @param startOffset - Optional starting offset (skips header validation if provided)
   * @param options - Optional read options (decompress function for .zst files)
   * @yields Records with their byte offsets
   */
  static async *readRecords(
    filePath: string,
    fs: FileSystemAdapter,
    startOffset?: number,
    options?: LogReadOptions
  ): AsyncGenerator<LogRecordWithOffset> {
    let buffer = await fs.readFile(filePath);

    // Check if file is compressed and decompress if needed
    const isCompressed = filePath.endsWith('.crdtlog.zst');
    if (isCompressed && options?.decompress) {
      buffer = await options.decompress(buffer);
    } else if (isCompressed && !options?.decompress) {
      throw new Error(`Compressed log file '${filePath}' requires decompress option`);
    }

    let offset: number;

    if (startOffset !== undefined) {
      offset = startOffset;
    } else {
      // Validate header
      const header = readLogHeader(buffer);
      if (!header.valid) {
        throw new Error(`Invalid log file '${filePath}': ${header.error}`);
      }
      offset = LOG_HEADER_SIZE;
    }

    // Read records
    while (offset < buffer.length) {
      const recordOffset = offset;
      const record = readLogRecord(buffer, offset);

      if (record.terminated) {
        break;
      }

      yield {
        timestamp: record.timestamp,
        sequence: record.sequence,
        data: record.data,
        offset: recordOffset,
        bytesRead: record.bytesRead,
      };

      offset += record.bytesRead;
    }
  }

  /**
   * Read all records from a log file as an array.
   * Supports both compressed (.crdtlog.zst) and uncompressed (.crdtlog) files.
   *
   * @param filePath - Path to the log file
   * @param fs - File system adapter
   * @param startOffset - Optional starting offset
   * @param options - Optional read options (decompress function for .zst files)
   * @returns Array of records
   */
  static async readAllRecords(
    filePath: string,
    fs: FileSystemAdapter,
    startOffset?: number,
    options?: LogReadOptions
  ): Promise<LogRecordWithOffset[]> {
    const records: LogRecordWithOffset[] = [];
    for await (const record of this.readRecords(filePath, fs, startOffset, options)) {
      records.push(record);
    }
    return records;
  }

  /**
   * Validate a log file's header.
   * Supports both compressed (.crdtlog.zst) and uncompressed (.crdtlog) files.
   *
   * @param filePath - Path to the log file
   * @param fs - File system adapter
   * @param options - Optional read options (decompress function for .zst files)
   * @returns Validation result with version info
   */
  static async validateHeader(
    filePath: string,
    fs: FileSystemAdapter,
    options?: LogReadOptions
  ): Promise<{ valid: boolean; version: number; error?: string }> {
    let buffer = await fs.readFile(filePath);

    // Check if file is compressed and decompress if needed
    const isCompressed = filePath.endsWith('.crdtlog.zst');
    if (isCompressed && options?.decompress) {
      buffer = await options.decompress(buffer);
    } else if (isCompressed && !options?.decompress) {
      return { valid: false, version: 0, error: 'Compressed file requires decompress option' };
    }

    return readLogHeader(buffer);
  }
}
