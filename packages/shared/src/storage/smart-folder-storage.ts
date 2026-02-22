/**
 * SmartFolderStorage - Manages smart folder storage using append-only logs
 *
 * Handles loading smart folders from snapshots/logs and saving updates.
 * Each SD has one smart folders document containing all smart folders
 * (singleton per SD, same pattern as ProjectsStorage).
 *
 * @see ADR/storage/format-design.md for specification
 * @see plans/virtual-folders/plan-final.md
 */

import * as Y from 'yjs';
import { LogWriter } from './log-writer.js';
import { LogReader } from './log-reader.js';
import { SnapshotReader } from './snapshot-reader.js';
import type { FileSystemAdapter } from './types.js';
import type {
  LogCompressionOptions,
  VectorClock,
  SaveUpdateResult,
} from './note-storage-manager.js';

/** Smart folder paths */
export interface SmartFolderPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading smart folders */
export interface LoadSmartFoldersResult {
  doc: Y.Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by SmartFolderStorage */
export interface SmartFolderSyncStateDb {
  getSmartFolderSyncState(sdId: string): Promise<{
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  } | null>;
  upsertSmartFolderSyncState(state: {
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  }): Promise<void>;
}

export class SmartFolderStorage {
  private readonly fs: FileSystemAdapter;
  private readonly db: SmartFolderSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: SmartFolderSyncStateDb,
    profileId: string,
    instanceId: string,
    compressionOptions?: LogCompressionOptions
  ) {
    this.fs = fs;
    this.db = db;
    this.profileId = profileId;
    this.instanceId = instanceId;
    this.compressionOptions = compressionOptions;
  }

  /**
   * Load smart folders from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadSmartFolders(sdId: string, paths: SmartFolderPaths): Promise<LoadSmartFoldersResult> {
    const doc = new Y.Doc();
    const vectorClock: VectorClock = {};

    // Try to load from snapshot
    const bestSnapshot = await SnapshotReader.findBestSnapshot(paths.snapshots, this.fs);

    if (bestSnapshot) {
      const snapshot = await SnapshotReader.readSnapshot(bestSnapshot.path, this.fs);

      // Apply snapshot state
      Y.applyUpdate(doc, snapshot.documentState);

      // Build vector clock from snapshot
      for (const entry of snapshot.vectorClock) {
        vectorClock[entry.instanceId] = {
          sequence: entry.sequence,
          offset: entry.offset,
          file: entry.filename,
        };
      }
    }

    // Apply log records not covered by snapshot
    await this.applyLogRecords(doc, vectorClock, paths.logs);

    // Initialize our sequence counter from the vector clock
    this.initializeSequenceFromVectorClock(sdId, vectorClock);

    return { doc, vectorClock };
  }

  /**
   * Load smart folders from DB cache (fast path).
   * Returns null if no cache exists.
   */
  async loadSmartFoldersFromCache(
    sdId: string,
    paths: SmartFolderPaths
  ): Promise<LoadSmartFoldersResult | null> {
    const cached = await this.db.getSmartFolderSyncState(sdId);

    if (!cached) {
      return null;
    }

    const doc = new Y.Doc();
    const vectorClock: VectorClock = JSON.parse(cached.vectorClock) as VectorClock;

    // Apply cached state
    Y.applyUpdate(doc, cached.documentState);

    // Apply any new log records since cache
    await this.applyLogRecords(doc, vectorClock, paths.logs);

    // Initialize our sequence counter from the vector clock
    this.initializeSequenceFromVectorClock(sdId, vectorClock);

    return { doc, vectorClock };
  }

  /**
   * Save an update to the log file.
   */
  async saveUpdate(
    sdId: string,
    paths: SmartFolderPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const writer = this.getLogWriter(sdId, paths);

    // Get next sequence number
    const sequence = (this.sequences.get(sdId) || 0) + 1;
    this.sequences.set(sdId, sequence);

    const timestamp = Date.now();
    const result = await writer.appendRecord(timestamp, sequence, update);

    return {
      sequence,
      offset: result.offset,
      file: result.file,
    };
  }

  /**
   * Save document state to database (for fast loading).
   */
  async saveDbSnapshot(sdId: string, doc: Y.Doc, vectorClock: VectorClock): Promise<void> {
    const documentState = Y.encodeStateAsUpdate(doc);

    await this.db.upsertSmartFolderSyncState({
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for an SD's smart folders document.
   */
  getLogWriter(sdId: string, paths: SmartFolderPaths): LogWriter {
    const existing = this.logWriters.get(sdId);
    if (existing) {
      return existing;
    }

    const compress = this.compressionOptions?.compress;
    const writer = new LogWriter(
      paths.logs,
      this.profileId,
      this.instanceId,
      this.fs,
      compress
        ? {
            onRotate: async (oldFilePath) => {
              if (oldFilePath) {
                try {
                  const data = await this.fs.readFile(oldFilePath);
                  const compressed = await compress(data);
                  const compressedPath = oldFilePath + '.zst';
                  await this.fs.writeFile(compressedPath, compressed);
                  await this.fs.deleteFile(oldFilePath);
                  console.log(
                    `[SmartFolderStorage] Compressed ${oldFilePath} -> ${compressedPath}`
                  );
                } catch (error) {
                  console.warn(`[SmartFolderStorage] Failed to compress ${oldFilePath}:`, error);
                }
              }
            },
          }
        : undefined
    );
    this.logWriters.set(sdId, writer);
    return writer;
  }

  /**
   * Finalize all log writers.
   */
  async finalize(): Promise<void> {
    const writers = Array.from(this.logWriters.values());
    await Promise.all(writers.map((w) => w.finalize()));
    this.logWriters.clear();
  }

  /**
   * Initialize the sequence counter for smart folders from its vector clock.
   */
  private initializeSequenceFromVectorClock(sdId: string, vectorClock: VectorClock): void {
    const ourEntry = vectorClock[this.instanceId];
    if (ourEntry) {
      const currentSeq = this.sequences.get(sdId) || 0;
      if (ourEntry.sequence > currentSeq) {
        this.sequences.set(sdId, ourEntry.sequence);
        console.log(
          `[SmartFolderStorage] Initialized sequence for ${sdId} to ${ourEntry.sequence} (from vector clock)`
        );
      }
    }
  }

  /**
   * Apply log records not covered by the vector clock to the document.
   * Updates vectorClock in place.
   */
  private async applyLogRecords(
    doc: Y.Doc,
    vectorClock: VectorClock,
    logsDir: string
  ): Promise<void> {
    // List all log files
    const logFiles = await LogReader.listLogFiles(logsDir, this.fs);

    for (const logFile of logFiles) {
      const existingEntry = vectorClock[logFile.instanceId];

      // Determine where to start reading
      let startOffset: number | undefined;
      let startSequence = 0;

      if (existingEntry && existingEntry.file === logFile.filename) {
        startOffset = existingEntry.offset;
        startSequence = existingEntry.sequence;
      } else if (existingEntry) {
        if (logFile.filename <= existingEntry.file) {
          continue;
        }
        startOffset = undefined;
        startSequence = 0;
      }

      // Read and apply records
      let maxSequence = startSequence;
      let lastOffset = startOffset || 0;

      try {
        const decompressOpt = this.compressionOptions?.decompress;
        for await (const record of LogReader.readRecords(
          logFile.path,
          this.fs,
          startOffset,
          decompressOpt ? { decompress: decompressOpt } : undefined
        )) {
          if (record.sequence <= startSequence) {
            continue;
          }

          Y.applyUpdate(doc, record.data);

          if (record.sequence > maxSequence) {
            maxSequence = record.sequence;
          }
          lastOffset = record.offset + record.bytesRead;
        }
      } catch (error) {
        const errorMessage = (error as Error).message || '';
        if (
          errorMessage.includes('Truncated record') ||
          errorMessage.includes('Truncated header')
        ) {
          console.warn(
            `[SmartFolderStorage] Truncated log file ${logFile.filename} (cloud sync in progress), will retry:`,
            errorMessage
          );
          throw error;
        }
        console.warn(`[SmartFolderStorage] Error reading log file ${logFile.filename}:`, error);
      }

      // Update vector clock if we read any new records
      if (maxSequence > startSequence) {
        vectorClock[logFile.instanceId] = {
          sequence: maxSequence,
          offset: lastOffset,
          file: logFile.filename,
        };
      }
    }
  }
}
