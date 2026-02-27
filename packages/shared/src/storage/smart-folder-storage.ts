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
import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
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
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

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
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'SmartFolderStorage',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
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

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'SmartFolderStorage',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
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

    return saveUpdateQueued({
      queueKey: sdId,
      seqKey: sdId,
      writer,
      update,
      sequences: this.sequences,
      writeQueues: this.writeQueues,
    });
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

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'SmartFolderStorage',
    });
    this.logWriters.set(sdId, writer);
    return writer;
  }

  /**
   * Finalize all log writers.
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
