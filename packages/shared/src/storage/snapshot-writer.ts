/**
 * SnapshotWriter - Crash-safe snapshot file writer
 *
 * Implements the 0x00/0x01 write protocol for crash safety:
 * 1. Write header with status = 0x00 (incomplete)
 * 2. Write vector clock and document state
 * 3. fsync()
 * 4. Update status to 0x01 (complete)
 * 5. fsync()
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-non-null-assertion */
// Non-null assertions required for desktop's noUncheckedIndexedAccess

import {
  writeSnapshotHeader,
  writeVectorClock,
  SNAPSHOT_STATUS_COMPLETE,
  type VectorClockEntry,
} from './binary-format.js';
import type { FileSystemAdapter } from './types.js';

/** Options for snapshot writing */
export interface SnapshotWriteOptions {
  /** Profile ID - when provided, uses new filename format */
  profileId?: string;
  /** Compression function - when provided, compresses the snapshot with zstd */
  compress?: (data: Uint8Array) => Promise<Uint8Array>;
}

export class SnapshotWriter {
  /**
   * Write a snapshot file with crash-safe protocol.
   *
   * @param snapshotDir - Directory to write snapshot to
   * @param instanceId - Instance ID for filename
   * @param vectorClock - Vector clock entries
   * @param documentState - Yjs document state
   * @param fs - File system adapter
   * @param options - Optional settings (profileId for new format, compress for zstd)
   * @returns Full path to the written snapshot file
   */
  static async write(
    snapshotDir: string,
    instanceId: string,
    vectorClock: VectorClockEntry[],
    documentState: Uint8Array,
    fs: FileSystemAdapter,
    options?: SnapshotWriteOptions
  ): Promise<string> {
    const profileId = options?.profileId;
    const compress = options?.compress;
    const useNewFormat = !!profileId;

    // Ensure directory exists
    if (!(await fs.exists(snapshotDir))) {
      await fs.mkdir(snapshotDir);
    }

    // Generate unique filename
    const timestamp = await this.getUniqueTimestamp(snapshotDir, instanceId, fs, profileId);

    // Generate filename based on format
    let filename: string;
    if (useNewFormat) {
      // New format: {profile_id}.{instance_id}.{timestamp}.snapshot.zst
      filename = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
    } else {
      // Old format: {instanceId}_{timestamp}.snapshot
      filename = `${instanceId}_${timestamp}.snapshot`;
    }
    const filePath = fs.joinPath(snapshotDir, filename);

    // Build file content
    // Start with incomplete status (0x00)
    const header = writeSnapshotHeader(false);
    const vectorClockBytes = writeVectorClock(vectorClock);

    // Calculate total size and assemble
    const totalSize = header.length + vectorClockBytes.length + documentState.length;
    const fileContent = new Uint8Array(totalSize);
    let offset = 0;

    fileContent.set(header, offset);
    offset += header.length;

    fileContent.set(vectorClockBytes, offset);
    offset += vectorClockBytes.length;

    fileContent.set(documentState, offset);

    // Set status to complete before compression (since we can't seek into compressed data)
    fileContent[5] = SNAPSHOT_STATUS_COMPLETE;

    // Apply compression if provided (for new format)
    if (compress && useNewFormat) {
      const compressedContent = await compress(fileContent);
      // Crash-safe: write to temp file, then atomically rename to final path
      const tempPath = `${filePath}.tmp`;
      await fs.writeFile(tempPath, compressedContent);
      await fs.rename(tempPath, filePath);
      return filePath;
    }

    // Write incomplete file (old format crash-safe protocol)
    fileContent[5] = 0x00; // Reset to incomplete for old protocol
    await fs.writeFile(filePath, fileContent);

    // Update status byte to complete (0x01)
    // Status byte is at offset 5 (after 4-byte magic + 1-byte version)
    const statusByte = new Uint8Array([SNAPSHOT_STATUS_COMPLETE]);

    if (fs.seekWrite) {
      // Use seekWrite if available (more efficient)
      await fs.seekWrite(filePath, 5, statusByte);
    } else {
      // Fall back to read-modify-write
      const data = await fs.readFile(filePath);
      data[5] = SNAPSHOT_STATUS_COMPLETE;
      await fs.writeFile(filePath, data);
    }

    return filePath;
  }

  /**
   * Get a unique timestamp for the filename, handling collisions.
   */
  private static async getUniqueTimestamp(
    snapshotDir: string,
    instanceId: string,
    fs: FileSystemAdapter,
    profileId?: string
  ): Promise<number> {
    let timestamp = Date.now();

    // Check for existing files with this instance ID
    let files: string[];
    try {
      files = await fs.listFiles(snapshotDir);
    } catch {
      return timestamp;
    }

    const timestamps: number[] = [];

    for (const f of files) {
      // Check new format: {profile_id}.{instance_id}.{timestamp}.snapshot.zst
      if (profileId && f.startsWith(`${profileId}.${instanceId}.`) && f.endsWith('.snapshot.zst')) {
        const match = f.match(/\.(\d+)\.snapshot\.zst$/);
        if (match) {
          const ts = parseInt(match[1]!, 10);
          if (ts > 0) timestamps.push(ts);
        }
      }
      // Check old format: {instanceId}_{timestamp}.snapshot
      else if (f.startsWith(`${instanceId}_`) && f.endsWith('.snapshot')) {
        const match = f.match(/_(\d+)\.snapshot$/);
        if (match) {
          const ts = parseInt(match[1]!, 10);
          if (ts > 0) timestamps.push(ts);
        }
      }
    }

    if (timestamps.length > 0) {
      const maxTimestamp = Math.max(...timestamps);
      if (timestamp <= maxTimestamp) {
        timestamp = maxTimestamp + 1;
      }
    }

    return timestamp;
  }
}
