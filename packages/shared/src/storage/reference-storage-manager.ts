/**
 * ReferenceStorageManager - Manages reference CRDT storage using append-only logs
 *
 * Handles loading references from snapshots/logs and saving updates.
 * Follows the same pattern as TaskStorageManager.
 *
 * Per-item sharded storage: {SD}/references/{a}/{b}/{id}/logs/
 */

import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { ReferenceSyncState } from '../database/schema.js';
import type { LogCompressionOptions, VectorClock, SaveUpdateResult } from './storage-types.js';
import {
  loadFromDisk,
  loadFromCache,
  createLogWriter,
  initializeSequence,
  saveUpdateQueued,
  finalizeWriters,
} from './crdt-storage-engine.js';

/** Paths needed for reference storage operations */
interface ReferenceLogPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading a reference */
interface LoadReferenceResult {
  doc: import('yjs').Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by ReferenceStorageManager */
export interface ReferenceSyncStateDb {
  getReferenceSyncState(referenceId: string, sdId: string): Promise<ReferenceSyncState | null>;
  upsertReferenceSyncState(state: ReferenceSyncState): Promise<void>;
}

export class ReferenceStorageManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: ReferenceSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: ReferenceSyncStateDb,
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
   * Load a reference from storage (snapshots + logs).
   * Full load path — reads all files.
   */
  async loadReference(
    sdId: string,
    referenceId: string,
    paths: ReferenceLogPaths
  ): Promise<LoadReferenceResult> {
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ReferenceStorageManager',
    });

    initializeSequence(
      this.instanceId,
      `${sdId}:${referenceId}`,
      result.vectorClock,
      this.sequences
    );

    return result;
  }

  /**
   * Load a reference from DB cache (fast path).
   * If cache exists, loads cached state and applies any new log records.
   *
   * @returns LoadReferenceResult if cache exists, null otherwise
   */
  async loadReferenceFromCache(
    sdId: string,
    referenceId: string,
    paths: ReferenceLogPaths
  ): Promise<LoadReferenceResult | null> {
    const cached = await this.db.getReferenceSyncState(referenceId, sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ReferenceStorageManager',
    });

    initializeSequence(
      this.instanceId,
      `${sdId}:${referenceId}`,
      result.vectorClock,
      this.sequences
    );

    return result;
  }

  /**
   * Save an update to the log file.
   * Creates/appends to the current log file for this reference.
   *
   * Uses a queue to serialize writes per reference, ensuring records are written
   * in sequence order even when multiple updates arrive concurrently.
   */
  async saveUpdate(
    sdId: string,
    referenceId: string,
    paths: ReferenceLogPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const key = `${sdId}:${referenceId}`;
    const writer = this.getLogWriter(referenceId, paths);

    return saveUpdateQueued({
      queueKey: key,
      seqKey: key,
      writer,
      update,
      sequences: this.sequences,
      writeQueues: this.writeQueues,
    });
  }

  /**
   * Save document state to database (for fast loading).
   */
  async saveDbSnapshot(
    sdId: string,
    referenceId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    await this.db.upsertReferenceSyncState({
      referenceId,
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState: encodedState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for a reference.
   */
  getLogWriter(referenceId: string, paths: ReferenceLogPaths): LogWriter {
    const existing = this.logWriters.get(referenceId);
    if (existing) {
      return existing;
    }

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ReferenceStorageManager',
    });
    this.logWriters.set(referenceId, writer);
    return writer;
  }

  async drainWriteQueues(): Promise<void> {
    await Promise.allSettled(this.writeQueues.values());
  }

  async finalize(): Promise<void> {
    await this.drainWriteQueues();
    this.writeQueues.clear();
    await finalizeWriters(this.logWriters);
  }
}
