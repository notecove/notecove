/**
 * ProjectsStorage - Manages projects storage using append-only logs
 *
 * Handles loading projects from snapshots/logs and saving updates.
 * Each SD has one projects document containing all projects (unlike notes which have one per note).
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
 */

import * as Y from 'yjs';
import { LogWriter } from './log-writer.js';
import { LogReader } from './log-reader.js';
import { SnapshotReader } from './snapshot-reader.js';
import type { FileSystemAdapter } from './types.js';

/** Options for log compression/decompression */
export interface LogCompressionOptions {
  /** Compress data using zstd. Used to compress old log files on rotation. */
  compress?: (data: Uint8Array) => Promise<Uint8Array>;
  /** Decompress data using zstd. Used to read compressed .crdtlog.zst files. */
  decompress?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** Vector clock format stored in DB */
export interface VectorClock {
  [instanceId: string]: {
    sequence: number;
    offset: number;
    file: string;
  };
}

/** Projects paths */
export interface ProjectsPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading projects */
export interface LoadProjectsResult {
  doc: Y.Doc;
  vectorClock: VectorClock;
}

/** Result of saving an update */
export interface SaveUpdateResult {
  sequence: number;
  offset: number;
  file: string;
}

/** Database operations needed by ProjectsStorage */
export interface ProjectsSyncStateDb {
  getProjectsSyncState(sdId: string): Promise<{
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  } | null>;
  upsertProjectsSyncState(state: {
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  }): Promise<void>;
}

export class ProjectsStorage {
  private readonly fs: FileSystemAdapter;
  private readonly db: ProjectsSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: ProjectsSyncStateDb,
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
   * Load projects from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadProjects(sdId: string, paths: ProjectsPaths): Promise<LoadProjectsResult> {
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
   * Load projects from DB cache (fast path).
   * Returns null if no cache exists.
   */
  async loadProjectsFromCache(
    sdId: string,
    paths: ProjectsPaths
  ): Promise<LoadProjectsResult | null> {
    const cached = await this.db.getProjectsSyncState(sdId);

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
    paths: ProjectsPaths,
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

    await this.db.upsertProjectsSyncState({
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for an SD's projects document.
   */
  getLogWriter(sdId: string, paths: ProjectsPaths): LogWriter {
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
                  console.log(`[ProjectsStorage] Compressed ${oldFilePath} -> ${compressedPath}`);
                } catch (error) {
                  console.warn(`[ProjectsStorage] Failed to compress ${oldFilePath}:`, error);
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
   * Initialize the sequence counter for projects from its vector clock.
   *
   * When this instance restarts and loads existing projects, the vector clock
   * shows the last sequence number we wrote. We must continue from there,
   * not start from 1, to avoid sequence violations in the CRDT system.
   */
  private initializeSequenceFromVectorClock(sdId: string, vectorClock: VectorClock): void {
    const ourEntry = vectorClock[this.instanceId];
    if (ourEntry) {
      const currentSeq = this.sequences.get(sdId) || 0;
      if (ourEntry.sequence > currentSeq) {
        this.sequences.set(sdId, ourEntry.sequence);
        console.log(
          `[ProjectsStorage] Initialized sequence for ${sdId} to ${ourEntry.sequence} (from vector clock)`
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
            `[ProjectsStorage] Truncated log file ${logFile.filename} (cloud sync in progress), will retry:`,
            errorMessage
          );
          throw error;
        }
        console.warn(`[ProjectsStorage] Error reading log file ${logFile.filename}:`, error);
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
