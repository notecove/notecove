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
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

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
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectsStorage',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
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

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectsStorage',
    });

    initializeSequence(this.instanceId, sdId, result.vectorClock, this.sequences);

    return result;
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

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectsStorage',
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
