/**
 * NoteStorageManager - Manages note storage using append-only logs
 *
 * Handles loading notes from snapshots/logs and saving updates.
 * Uses LogWriter for append-only writes and maintains DB snapshots for fast loading.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import type { LogWriter } from './log-writer.js';
import type { FileSystemAdapter } from './types.js';
import type { NoteSyncState } from '../database/schema.js';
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
export type { LogCompressionOptions, VectorClock } from './storage-types.js';

/** Paths needed for note storage operations */
export interface NoteLogPaths {
  logs: string;
  snapshots: string;
}

/** Result of loading a note */
export interface LoadNoteResult {
  doc: import('yjs').Doc;
  vectorClock: VectorClock;
}

/** Database operations needed by NoteStorageManager */
export interface NoteSyncStateDb {
  getNoteSyncState(noteId: string, sdId: string): Promise<NoteSyncState | null>;
  upsertNoteSyncState(state: NoteSyncState): Promise<void>;
}

export class NoteStorageManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: NoteSyncStateDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;
  private readonly logWriters: Map<string, LogWriter> = new Map();
  private readonly sequences: Map<string, number> = new Map();
  private readonly writeQueues: Map<string, Promise<SaveUpdateResult>> = new Map();

  constructor(
    fs: FileSystemAdapter,
    db: NoteSyncStateDb,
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
   * Load a note from storage (snapshots + logs).
   * This is the full load path - reads all files.
   */
  async loadNote(sdId: string, noteId: string, paths: NoteLogPaths): Promise<LoadNoteResult> {
    const result = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'NoteStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${noteId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Load a note from DB cache (fast path).
   * If cache exists, loads cached state and applies any new log records.
   *
   * @returns LoadNoteResult if cache exists, null otherwise
   */
  async loadNoteFromCache(
    sdId: string,
    noteId: string,
    paths: NoteLogPaths
  ): Promise<LoadNoteResult | null> {
    const cached = await this.db.getNoteSyncState(noteId, sdId);

    if (!cached) {
      return null;
    }

    const result = await loadFromCache({
      cachedDocumentState: cached.documentState,
      cachedVectorClockJson: cached.vectorClock,
      logsDir: paths.logs,
      snapshotsDir: paths.snapshots,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'NoteStorageManager',
    });

    initializeSequence(this.instanceId, `${sdId}:${noteId}`, result.vectorClock, this.sequences);

    return result;
  }

  /**
   * Save an update to the log file.
   * Creates/appends to the current log file for this note.
   *
   * Uses a queue to serialize writes per note, ensuring records are written
   * in sequence order even when multiple updates arrive concurrently.
   */
  async saveUpdate(
    sdId: string,
    noteId: string,
    paths: NoteLogPaths,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const key = `${sdId}:${noteId}`;
    const writer = this.getLogWriter(noteId, paths);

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
    noteId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    await this.db.upsertNoteSyncState({
      noteId,
      sdId,
      vectorClock: JSON.stringify(vectorClock),
      documentState: encodedState,
      updatedAt: Date.now(),
    });
  }

  /**
   * Get or create a LogWriter for a note.
   */
  getLogWriter(noteId: string, paths: NoteLogPaths): LogWriter {
    const existing = this.logWriters.get(noteId);
    if (existing) {
      return existing;
    }

    const writer = createLogWriter({
      logsDir: paths.logs,
      profileId: this.profileId,
      instanceId: this.instanceId,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'NoteStorageManager',
    });
    this.logWriters.set(noteId, writer);
    return writer;
  }

  /**
   * Finalize all log writers (write termination sentinels).
   * Call this when shutting down or switching notes.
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
