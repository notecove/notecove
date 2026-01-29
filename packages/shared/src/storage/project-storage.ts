/**
 * ProjectStorage - Manages project CRDT storage using append-only logs
 *
 * Similar to NoteStorageManager but for project documents.
 * Projects are lower-volume than notes, so this implementation is simpler.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import * as Y from 'yjs';
import { LogWriter } from './log-writer.js';
import { LogReader } from './log-reader.js';
import { SnapshotReader } from './snapshot-reader.js';
import type { FileSystemAdapter } from './types.js';
import type { UUID } from '../types.js';
import { ProjectDoc } from '../crdt/project-doc.js';

/** Options for log compression/decompression */
export interface LogCompressionOptions {
  /** Compress data using zstd. Used to compress old log files on rotation. */
  compress?: (data: Uint8Array) => Promise<Uint8Array>;
  /** Decompress data using zstd. Used to read compressed .crdtlog.zst files. */
  decompress?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** Paths needed for project storage operations */
export interface ProjectLogPaths {
  updates: string;
  snapshots: string;
}

/** Vector clock format stored in DB */
export interface VectorClock {
  [instanceId: string]: {
    sequence: number;
    offset: number;
    file: string;
  };
}

/** Result of loading a project */
export interface LoadProjectResult {
  projectDoc: ProjectDoc;
  vectorClock: VectorClock;
}

/** Result of saving an update */
export interface SaveUpdateResult {
  sequence: number;
  offset: number;
  file: string;
}

/** Database operations needed by ProjectStorage */
export interface ProjectSyncStateDb {
  getProjectSyncState(
    projectId: string,
    sdId: string
  ): Promise<{
    projectId: string;
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  } | null>;
  upsertProjectSyncState(state: {
    projectId: string;
    sdId: string;
    vectorClock: string;
    documentState: Uint8Array;
    updatedAt: number;
  }): Promise<void>;
}

export class ProjectStorage {
  private readonly fs: FileSystemAdapter;
  private readonly db: ProjectSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: ProjectSyncStateDb,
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
   * Load a project from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadProject(
    sdId: string,
    projectId: UUID,
    paths: ProjectLogPaths
  ): Promise<LoadProjectResult> {
    const doc = new Y.Doc();
    const vectorClock: VectorClock = {};

    // Step 1: Try to load from snapshot
    const bestSnapshot = await SnapshotReader.findBestSnapshot(paths.snapshots, this.fs);

    if (bestSnapshot) {
      const snapshot = await SnapshotReader.readSnapshot(bestSnapshot.path, this.fs);

      // Apply snapshot state to doc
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

    // Step 2: Apply log records not covered by snapshot
    await this.applyLogRecords(doc, vectorClock, paths.updates);

    // Step 3: Initialize our sequence counter from the vector clock
    this.initializeSequenceFromVectorClock(sdId, projectId, vectorClock);

    // Wrap in ProjectDoc
    const projectDoc = new ProjectDoc(projectId, doc);

    return { projectDoc, vectorClock };
  }

  /**
   * Load a project from DB cache (fast path).
   * If cache exists, loads cached state and applies any new log records.
   */
  async loadProjectFromCache(
    sdId: string,
    projectId: UUID,
    paths: ProjectLogPaths
  ): Promise<LoadProjectResult | null> {
    // Try to get cached state from DB
    const cached = await this.db.getProjectSyncState(projectId, sdId);

    if (!cached) {
      return null;
    }

    const doc = new Y.Doc();
    const vectorClock: VectorClock = JSON.parse(cached.vectorClock) as VectorClock;

    // Apply cached state
    Y.applyUpdate(doc, cached.documentState);

    // Apply any new log records since cache
    await this.applyLogRecords(doc, vectorClock, paths.updates);

    // Initialize our sequence counter from the vector clock
    this.initializeSequenceFromVectorClock(sdId, projectId, vectorClock);

    // Wrap in ProjectDoc
    const projectDoc = new ProjectDoc(projectId, doc);

    return { projectDoc, vectorClock };
  }

  /**
   * Save an update to the log file.
   * Creates/appends to the current log file for this project.
   */
  async saveUpdate(
    sdId: string,
    projectId: UUID,
    paths: ProjectLogPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const queueKey = `${sdId}:${projectId}`;

    // Chain this write after any pending writes for this project
    const previousWrite = this.writeQueues.get(queueKey) ?? Promise.resolve({} as SaveUpdateResult);

    const writePromise = previousWrite.then(async () => {
      const writer = this.getLogWriter(projectId, paths);

      // Get next sequence number
      const seqKey = `${sdId}:${projectId}`;
      const sequence = (this.sequences.get(seqKey) || 0) + 1;
      this.sequences.set(seqKey, sequence);

      const timestamp = Date.now();
      const result = await writer.appendRecord(timestamp, sequence, update);

      return {
        sequence,
        offset: result.offset,
        file: result.file,
      };
    });

    // Store this write as the new tail of the queue
    this.writeQueues.set(queueKey, writePromise);

    // Clean up the queue entry after completion to prevent memory leak
    void writePromise.finally(() => {
      if (this.writeQueues.get(queueKey) === writePromise) {
        this.writeQueues.delete(queueKey);
      }
    });

    return writePromise;
  }

  /**
   * Save document state to database (for fast loading).
   */
  async saveDbSnapshot(
    sdId: string,
    projectId: UUID,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    await this.db.upsertProjectSyncState({
      projectId,
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState: encodedState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for a project.
   */
  getLogWriter(projectId: UUID, paths: ProjectLogPaths): LogWriter {
    const existing = this.logWriters.get(projectId);
    if (existing) {
      return existing;
    }

    const compress = this.compressionOptions?.compress;
    const writer = new LogWriter(
      paths.updates,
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
                  console.log(`[ProjectStorage] Compressed ${oldFilePath} -> ${compressedPath}`);
                } catch (error) {
                  console.warn(`[ProjectStorage] Failed to compress ${oldFilePath}:`, error);
                }
              }
            },
          }
        : undefined
    );
    this.logWriters.set(projectId, writer);
    return writer;
  }

  /**
   * Finalize all log writers (write termination sentinels).
   * Call this when shutting down.
   */
  async finalize(): Promise<void> {
    const writers = Array.from(this.logWriters.values());
    await Promise.all(writers.map((w) => w.finalize()));
    this.logWriters.clear();
  }

  /**
   * Initialize the sequence counter for a project from its vector clock.
   */
  private initializeSequenceFromVectorClock(
    sdId: string,
    projectId: UUID,
    vectorClock: VectorClock
  ): void {
    const ourEntry = vectorClock[this.instanceId];
    if (ourEntry) {
      const seqKey = `${sdId}:${projectId}`;
      const currentSeq = this.sequences.get(seqKey) || 0;
      if (ourEntry.sequence > currentSeq) {
        this.sequences.set(seqKey, ourEntry.sequence);
        console.log(
          `[ProjectStorage] Initialized sequence for ${seqKey} to ${ourEntry.sequence} (from vector clock)`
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
    updatesDir: string
  ): Promise<void> {
    // List all log files
    const logFiles = await LogReader.listLogFiles(updatesDir, this.fs);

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
            `[ProjectStorage] Truncated log file ${logFile.filename} (cloud sync in progress), will retry:`,
            errorMessage
          );
          throw error;
        }
        console.warn(`[ProjectStorage] Error reading log file ${logFile.filename}:`, error);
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
