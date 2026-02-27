/**
 * FolderStorageManager - Manages folder tree storage using append-only logs
 *
 * Handles loading folder trees from snapshots/logs and saving updates.
 * Each SD has one folder tree (unlike notes which have one per note).
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import * as Y from 'yjs';
import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { FolderSyncState } from '../database/schema.js';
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

/** Folder tree paths */
export interface FolderPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading a folder tree */
export interface LoadFolderTreeResult {
  doc: Y.Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by FolderStorageManager */
export interface FolderSyncStateDb {
  getFolderSyncState(sdId: string): Promise<FolderSyncState | null>;
  upsertFolderSyncState(state: FolderSyncState): Promise<void>;
}

export class FolderStorageManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: FolderSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: FolderSyncStateDb,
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
   * Load a folder tree from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadFolderTree(sdId: string, paths: FolderPaths): Promise<LoadFolderTreeResult> {
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'FolderStorageManager',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Load a folder tree from DB cache (fast path).
   * Returns null if no cache exists.
   */
  async loadFolderTreeFromCache(
    sdId: string,
    paths: FolderPaths
  ): Promise<LoadFolderTreeResult | null> {
    const cached = await this.db.getFolderSyncState(sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'FolderStorageManager',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Save an update to the log file.
   */
  async saveUpdate(
    sdId: string,
    paths: FolderPaths,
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

    await this.db.upsertFolderSyncState({
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for an SD's folder tree.
   */
  getLogWriter(sdId: string, paths: FolderPaths): LogWriter {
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
      logTag: 'FolderStorageManager',
    });
    this.logWriters.set(sdId, writer);
    return writer;
  }

  /**
   * Drain pending write queues without finalizing writers.
   * Useful for test cleanup where you need writes to settle but don't want to
   * prevent future writes (which finalize does).
   */
  async drainWriteQueues(): Promise<void> {
    await Promise.allSettled(this.writeQueues.values());
  }

  /**
   * Finalize: drain pending write queues, then finalize all log writers.
   */
  async finalize(): Promise<void> {
    await this.drainWriteQueues();
    this.writeQueues.clear();
    await finalizeWriters(this.logWriters);
  }
}
