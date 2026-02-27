/**
 * TaskStorageManager - Manages task storage using append-only logs
 *
 * Handles loading tasks from snapshots/logs and saving updates.
 * Uses LogWriter for append-only writes and maintains DB snapshots for fast loading.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { TaskSyncState } from '../database/schema.js';
import type { LogCompressionOptions, VectorClock, SaveUpdateResult } from './storage-types.js';
import {
  loadFromDisk,
  loadFromCache,
  createLogWriter,
  initializeSequence,
  saveUpdateQueued,
  finalizeWriters,
} from './crdt-storage-engine.js';

// Re-export shared types for backward compatibility
export type { LogCompressionOptions, VectorClock, SaveUpdateResult } from './storage-types.js';

/** Paths needed for task storage operations */
export interface TaskLogPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading a task */
export interface LoadTaskResult {
  doc: import('yjs').Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by TaskStorageManager */
export interface TaskSyncStateDb {
  getTaskSyncState(taskId: string, sdId: string): Promise<TaskSyncState | null>;
  upsertTaskSyncState(state: TaskSyncState): Promise<void>;
}

export class TaskStorageManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: TaskSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: TaskSyncStateDb,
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
   * Load a task from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadTask(sdId: string, taskId: string, paths: TaskLogPaths): Promise<LoadTaskResult> {
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'TaskStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${taskId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Load a task from DB cache (fast path).
   * If cache exists, loads cached state and applies any new log records.
   *
   * @returns LoadTaskResult if cache exists, null otherwise
   */
  async loadTaskFromCache(
    sdId: string,
    taskId: string,
    paths: TaskLogPaths
  ): Promise<LoadTaskResult | null> {
    const cached = await this.db.getTaskSyncState(taskId, sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'TaskStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${taskId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Save an update to the log file.
   * Creates/appends to the current log file for this task.
   *
   * Uses a queue to serialize writes per task, ensuring records are written
   * in sequence order even when multiple updates arrive concurrently.
   */
  async saveUpdate(
    sdId: string,
    taskId: string,
    paths: TaskLogPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const key = `${sdId}:${taskId}`;
    const writer = this.getLogWriter(taskId, paths);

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
    taskId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    await this.db.upsertTaskSyncState({
      taskId,
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState: encodedState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for a task.
   */
  getLogWriter(taskId: string, paths: TaskLogPaths): LogWriter {
    const existing = this.logWriters.get(taskId);
    if (existing) {
      return existing;
    }

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'TaskStorageManager',
    });
    this.logWriters.set(taskId, writer);
    return writer;
  }

  /**
   * Finalize all log writers (write termination sentinels).
   * Call this when shutting down or switching tasks.
   */
  async drainWriteQueues(): Promise<void> {
    await Promise.allSettled(this.writeQueues.values());
  }

  async finalize(): Promise<void> {
    await this.drainWriteQueues();
    this.writeQueues.clear();
    await finalizeWriters(this.logWriters);
  }
}
