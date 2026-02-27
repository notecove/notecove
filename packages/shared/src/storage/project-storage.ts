/**
 * ProjectStorage - Manages project CRDT storage using append-only logs
 *
 * Similar to NoteStorageManager but for project documents.
 * Projects are lower-volume than notes, so this implementation is simpler.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { UUID } from '../types.js';
import { ProjectDoc } from '../crdt/project-doc.js';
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

/** Paths needed for project storage operations */
export interface ProjectLogPaths {
  updates: string;
  snapshots: string;
}

/** Result of loading a project */
export interface LoadProjectResult {
  projectDoc: ProjectDoc;
  vectorClock: VectorClock;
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
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.updates,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectStorage',
    });

    initializeSequence(this.instanceId, `${sdId}:${projectId}`, result.vectorClock, this.sequences);

    const projectDoc = new ProjectDoc(projectId, result.doc);
    return { projectDoc, vectorClock: result.vectorClock };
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
    const cached = await this.db.getProjectSyncState(projectId, sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.updates,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectStorage',
    });

    initializeSequence(this.instanceId, `${sdId}:${projectId}`, result.vectorClock, this.sequences);

    const projectDoc = new ProjectDoc(projectId, result.doc);
    return { projectDoc, vectorClock: result.vectorClock };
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
    const key = `${sdId}:${projectId}`;
    const writer = this.getLogWriter(projectId, paths);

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

    const writer = createLogWriter({
      logsDir: paths.updates,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'ProjectStorage',
    });
    this.logWriters.set(projectId, writer);
    return writer;
  }

  /**
   * Finalize all log writers (write termination sentinels).
   * Call this when shutting down.
   */
  async finalize(): Promise<void> {
    await finalizeWriters(this.logWriters);
  }
}
