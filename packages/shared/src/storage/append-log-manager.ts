/**
 * AppendLogManager - High-level storage manager using append-only logs
 *
 * Provides a similar interface to UpdateManager but uses the new
 * append-only log format for better performance and reliability.
 *
 * @see STORAGE-FORMAT-DESIGN.md for specification
 */

import * as Y from 'yjs';
import {
  NoteStorageManager,
  type VectorClock,
  type NoteSyncStateDb,
  type LogCompressionOptions,
} from './note-storage-manager.js';
import { loadFromDisk } from './crdt-storage-engine.js';
import { TaskStorageManager, type TaskSyncStateDb } from './task-storage-manager.js';
import { FolderStorageManager, type FolderSyncStateDb } from './folder-storage-manager.js';
import { ProjectsStorage, type ProjectsSyncStateDb } from './projects-storage.js';
import { SmartFolderStorage, type SmartFolderSyncStateDb } from './smart-folder-storage.js';
import { ReferenceStorageManager, type ReferenceSyncStateDb } from './reference-storage-manager.js';
import { ChannelStorageManager, type ChatChannelSyncStateDb } from './channel-storage-manager.js';
import { LogSync } from './log-sync.js';
import { SnapshotReader } from './snapshot-reader.js';
import { SnapshotWriter, type SnapshotWriteOptions } from './snapshot-writer.js';
import type { SaveUpdateResult } from './storage-types.js';
import type { FileSystemAdapter } from './types.js';
import { VIRTUAL_FOLDERS_DIR_NAME } from './sd-structure.js';
import { getShardedPath } from '../utils/sharding.js';
import { AppError } from '../logging/types.js';

/** Storage Directory registration */
interface SDRegistration {
  id: string;
  path: string;
}

/** Result of loading a document */
export interface LoadResult {
  doc: Y.Doc;
  vectorClock: VectorClock;
}

/** Combined database interface for AppendLogManager */
export interface AppendLogManagerDb
  extends
    NoteSyncStateDb,
    TaskSyncStateDb,
    FolderSyncStateDb,
    ProjectsSyncStateDb,
    SmartFolderSyncStateDb,
    ReferenceSyncStateDb,
    ChatChannelSyncStateDb {}

export class AppendLogManager {
  private readonly fs: FileSystemAdapter;
  private readonly db: AppendLogManagerDb;
  private readonly profileId: string;
  private readonly instanceId: string;
  private readonly compressionOptions: LogCompressionOptions | undefined;

  private readonly registeredSDs = new Map<string, SDRegistration>();
  private readonly noteManagers = new Map<string, NoteStorageManager>();
  private readonly taskManagers = new Map<string, TaskStorageManager>();
  private readonly folderManagers = new Map<string, FolderStorageManager>();
  private readonly projectsManagers = new Map<string, ProjectsStorage>();
  private readonly smartFolderManagers = new Map<string, SmartFolderStorage>();
  private readonly referenceManagers = new Map<string, ReferenceStorageManager>();
  private readonly channelManagers = new Map<string, ChannelStorageManager>();

  /** Track current vector clocks per note for snapshot building */
  private readonly noteVectorClocks = new Map<string, VectorClock>();
  private readonly taskVectorClocks = new Map<string, VectorClock>();
  private readonly folderVectorClocks = new Map<string, VectorClock>();
  private readonly projectsVectorClocks = new Map<string, VectorClock>();
  private readonly smartFolderVectorClocks = new Map<string, VectorClock>();
  private readonly referenceVectorClocks = new Map<string, VectorClock>();
  private readonly channelVectorClocks = new Map<string, VectorClock>();

  constructor(
    fs: FileSystemAdapter,
    db: AppendLogManagerDb,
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
   * Get the profile ID.
   */
  getProfileId(): string {
    return this.profileId;
  }

  /**
   * Register a Storage Directory.
   */
  registerSD(sdId: string, sdPath: string): void {
    this.registeredSDs.set(sdId, { id: sdId, path: sdPath });
  }

  /**
   * Unregister a Storage Directory.
   */
  unregisterSD(sdId: string): void {
    this.registeredSDs.delete(sdId);
  }

  /**
   * Check if an SD is registered.
   */
  hasSD(sdId: string): boolean {
    return this.registeredSDs.has(sdId);
  }

  /**
   * Get the path for an SD.
   */
  getSDPath(sdId: string): string {
    const sd = this.registeredSDs.get(sdId);
    if (!sd) {
      throw new AppError(`Storage Directory not registered: ${sdId}`, {
        operation: 'getSDPath',
        component: 'AppendLogManager',
        recoverable: false,
        data: { sdId },
      });
    }
    return sd.path;
  }

  /**
   * Get note paths for a given SD and note.
   * Uses sharding: {SD}/notes/{first}/{second}/{noteId}/
   */
  private getNotePaths(
    sdId: string,
    noteId: string
  ): { logs: string; snapshots: string; root: string } {
    const sdPath = this.getSDPath(sdId);
    // Generate sharded path: notes/a/b/abc123/ (with trailing slash)
    const shardedRelativePath = getShardedPath('notes', noteId);
    // Remove trailing slash before joining to avoid double slashes
    const noteRoot = this.fs.joinPath(sdPath, shardedRelativePath.slice(0, -1));
    return {
      root: noteRoot,
      logs: this.fs.joinPath(noteRoot, 'logs'),
      snapshots: this.fs.joinPath(noteRoot, 'snapshots'),
    };
  }

  /**
   * Get task paths for a given SD and task.
   * Uses sharding: {SD}/tasks/{first}/{second}/{taskId}/
   */
  private getTaskPaths(
    sdId: string,
    taskId: string
  ): { logs: string; snapshots: string; root: string } {
    const sdPath = this.getSDPath(sdId);
    // Generate sharded path: tasks/a/b/abc123/ (with trailing slash)
    const shardedRelativePath = getShardedPath('tasks', taskId);
    // Remove trailing slash before joining to avoid double slashes
    const taskRoot = this.fs.joinPath(sdPath, shardedRelativePath.slice(0, -1));
    return {
      root: taskRoot,
      logs: this.fs.joinPath(taskRoot, 'logs'),
      snapshots: this.fs.joinPath(taskRoot, 'snapshots'),
    };
  }

  /**
   * Get folder paths for a given SD.
   */
  private getFolderPaths(sdId: string): { logs: string; snapshots: string } {
    const sdPath = this.getSDPath(sdId);
    return {
      logs: this.fs.joinPath(sdPath, 'folders', 'logs'),
      snapshots: this.fs.joinPath(sdPath, 'folders', 'snapshots'),
    };
  }

  /**
   * Get projects paths for a given SD.
   * Projects are stored at top level: {SD}/projects/
   */
  private getProjectsPaths(sdId: string): { logs: string; snapshots: string } {
    const sdPath = this.getSDPath(sdId);
    return {
      logs: this.fs.joinPath(sdPath, 'projects', 'logs'),
      snapshots: this.fs.joinPath(sdPath, 'projects', 'snapshots'),
    };
  }

  /**
   * Get smart folder paths for a given SD.
   * Smart folders are stored at: {SD}/virtual-folders/
   */
  private getSmartFolderPaths(sdId: string): { logs: string; snapshots: string } {
    const sdPath = this.getSDPath(sdId);
    return {
      logs: this.fs.joinPath(sdPath, VIRTUAL_FOLDERS_DIR_NAME, 'logs'),
      snapshots: this.fs.joinPath(sdPath, VIRTUAL_FOLDERS_DIR_NAME, 'snapshots'),
    };
  }

  /**
   * Get or create a NoteStorageManager for an SD.
   */
  private getNoteManager(sdId: string): NoteStorageManager {
    let manager = this.noteManagers.get(sdId);
    if (!manager) {
      manager = new NoteStorageManager(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.noteManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get or create a TaskStorageManager for an SD.
   */
  private getTaskManager(sdId: string): TaskStorageManager {
    let manager = this.taskManagers.get(sdId);
    if (!manager) {
      manager = new TaskStorageManager(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.taskManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get or create a FolderStorageManager for an SD.
   */
  private getFolderManager(sdId: string): FolderStorageManager {
    let manager = this.folderManagers.get(sdId);
    if (!manager) {
      manager = new FolderStorageManager(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.folderManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get or create a ProjectsStorage for an SD.
   */
  private getProjectsManager(sdId: string): ProjectsStorage {
    let manager = this.projectsManagers.get(sdId);
    if (!manager) {
      manager = new ProjectsStorage(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.projectsManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get or create a SmartFolderStorage for an SD.
   */
  private getSmartFolderManager(sdId: string): SmartFolderStorage {
    let manager = this.smartFolderManagers.get(sdId);
    if (!manager) {
      manager = new SmartFolderStorage(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.smartFolderManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get reference paths for a given SD and reference.
   * Uses sharding: {SD}/references/{first}/{second}/{referenceId}/
   */
  private getReferencePaths(
    sdId: string,
    referenceId: string
  ): { logs: string; snapshots: string; root: string } {
    const sdPath = this.getSDPath(sdId);
    const shardedRelativePath = getShardedPath('references', referenceId);
    const referenceRoot = this.fs.joinPath(sdPath, shardedRelativePath.slice(0, -1));
    return {
      root: referenceRoot,
      logs: this.fs.joinPath(referenceRoot, 'logs'),
      snapshots: this.fs.joinPath(referenceRoot, 'snapshots'),
    };
  }

  /**
   * Get or create a ReferenceStorageManager for an SD.
   */
  private getReferenceManager(sdId: string): ReferenceStorageManager {
    let manager = this.referenceManagers.get(sdId);
    if (!manager) {
      manager = new ReferenceStorageManager(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.referenceManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Get channel paths for a given SD and channel.
   * Uses sharding: {SD}/channels/{first}/{second}/{channelId}/
   */
  private getChannelPaths(
    sdId: string,
    channelId: string
  ): { logs: string; snapshots: string; root: string } {
    const sdPath = this.getSDPath(sdId);
    const shardedRelativePath = getShardedPath('channels', channelId);
    const channelRoot = this.fs.joinPath(sdPath, shardedRelativePath.slice(0, -1));
    return {
      root: channelRoot,
      logs: this.fs.joinPath(channelRoot, 'logs'),
      snapshots: this.fs.joinPath(channelRoot, 'snapshots'),
    };
  }

  /**
   * Get or create a ChannelStorageManager for an SD.
   */
  private getChannelManager(sdId: string): ChannelStorageManager {
    let manager = this.channelManagers.get(sdId);
    if (!manager) {
      manager = new ChannelStorageManager(
        this.fs,
        this.db,
        this.profileId,
        this.instanceId,
        this.compressionOptions
      );
      this.channelManagers.set(sdId, manager);
    }
    return manager;
  }

  /**
   * Write a note update to the log file.
   * Returns the save result with sequence number, offset, and file.
   */
  async writeNoteUpdate(
    sdId: string,
    noteId: string,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const manager = this.getNoteManager(sdId);
    const paths = this.getNotePaths(sdId, noteId);

    const result = await manager.saveUpdate(sdId, noteId, paths, update);

    // Update vector clock for this note
    const key = `${sdId}:${noteId}`;
    const existingClock = this.noteVectorClocks.get(key) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.noteVectorClocks.set(key, existingClock);

    return result;
  }

  /**
   * Write a task update to the log file.
   * Returns the save result with sequence number, offset, and file.
   */
  async writeTaskUpdate(
    sdId: string,
    taskId: string,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const manager = this.getTaskManager(sdId);
    const paths = this.getTaskPaths(sdId, taskId);

    const result = await manager.saveUpdate(sdId, taskId, paths, update);

    // Update vector clock for this task
    const key = `${sdId}:${taskId}`;
    const existingClock = this.taskVectorClocks.get(key) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.taskVectorClocks.set(key, existingClock);

    return result;
  }

  /**
   * Write a folder tree update to the log file.
   * Returns the sequence number of the written update.
   */
  async writeFolderUpdate(sdId: string, update: Uint8Array): Promise<number> {
    const manager = this.getFolderManager(sdId);
    const paths = this.getFolderPaths(sdId);

    const result = await manager.saveUpdate(sdId, paths, update);

    // Update vector clock for folders
    const existingClock = this.folderVectorClocks.get(sdId) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.folderVectorClocks.set(sdId, existingClock);

    return result.sequence;
  }

  /**
   * Load a note from storage.
   * First tries DB cache, then falls back to full load from files.
   * Uses sharded paths: {SD}/notes/{first}/{second}/{noteId}/
   * The cache + vector clock system ensures convergence:
   * - Cached state is applied first
   * - Then new log records (not covered by cached vector clock) are applied
   * - Result converges to the correct state
   */
  async loadNote(sdId: string, noteId: string): Promise<LoadResult> {
    const manager = this.getNoteManager(sdId);
    const paths = this.getNotePaths(sdId, noteId);

    // Try cache first - it will automatically apply any new log records
    const cached = await manager.loadNoteFromCache(sdId, noteId, paths);
    if (cached) {
      // Validate that the cached doc has metadata (id field in the metadata Y.Map).
      // If the DB snapshot was saved with empty content (corrupted state), the metadata
      // map will be missing its 'id' entry. In that case, discard the cached result and
      // fall through to a full disk load so the correct content is recovered.
      if (!cached.doc.getMap('metadata').has('id')) {
        console.warn(
          `[AppendLogManager] DB snapshot for note ${noteId} has no metadata 'id' field — ` +
            `snapshot may be corrupt; falling through to full disk load for recovery`
        );
        cached.doc.destroy();
        // Fall through to disk load below
      } else {
        // DO NOT update noteVectorClocks here - it will be updated when we save a snapshot
        // The cached.vectorClock represents what's in the loaded doc, but we should only
        // persist it when we actually save a snapshot with that state
        console.log(
          `[AppendLogManager] Loaded note ${noteId} from DB cache + new logs (sharded), vector clock:`,
          JSON.stringify(cached.vectorClock)
        );
        return cached;
      }
    }

    // Full load from files (no cache exists, or cache was corrupt)
    const result = await manager.loadNote(sdId, noteId, paths);
    // DO NOT update noteVectorClocks here either - same reason as above
    console.log(
      `[AppendLogManager] Loaded note ${noteId} from files (no cache, sharded), vector clock:`,
      JSON.stringify(result.vectorClock)
    );

    // Save DB snapshot so the next cold load hits the cache path instead of replaying logs again.
    // Fire-and-forget: don't block the caller, failures are non-fatal (next load just repeats work).
    const encodedState = Y.encodeStateAsUpdate(result.doc);
    void manager
      .saveDbSnapshot(sdId, noteId, encodedState, result.vectorClock)
      .then(() => console.log(`[AppendLogManager] Saved post-load DB snapshot for note ${noteId}`))
      .catch((err: unknown) =>
        console.error(
          `[AppendLogManager] Failed to save post-load DB snapshot for note ${noteId}:`,
          err
        )
      );

    return result;
  }

  /**
   * Load a task from storage.
   * First tries DB cache, then falls back to full load from files.
   * Uses sharded paths: {SD}/tasks/{first}/{second}/{taskId}/
   * The cache + vector clock system ensures convergence:
   * - Cached state is applied first
   * - Then new log records (not covered by cached vector clock) are applied
   * - Result converges to the correct state
   */
  async loadTask(sdId: string, taskId: string): Promise<LoadResult> {
    const manager = this.getTaskManager(sdId);
    const paths = this.getTaskPaths(sdId, taskId);

    // Try cache first - it will automatically apply any new log records
    const cached = await manager.loadTaskFromCache(sdId, taskId, paths);
    if (cached) {
      // DO NOT update taskVectorClocks here - it will be updated when we save a snapshot
      // The cached.vectorClock represents what's in the loaded doc, but we should only
      // persist it when we actually save a snapshot with that state
      console.log(`[AppendLogManager] Loaded task ${taskId} from DB cache + new logs (sharded)`);
      return cached;
    }

    // Full load from files (no cache exists)
    const result = await manager.loadTask(sdId, taskId, paths);
    // DO NOT update taskVectorClocks here either - same reason as above
    console.log(`[AppendLogManager] Loaded task ${taskId} from files (no cache, sharded)`);

    // Save DB snapshot so the next cold load hits the cache path instead of replaying logs again.
    // Fire-and-forget: don't block the caller, failures are non-fatal.
    const encodedState = Y.encodeStateAsUpdate(result.doc);
    void manager
      .saveDbSnapshot(sdId, taskId, encodedState, result.vectorClock)
      .then(() => console.log(`[AppendLogManager] Saved post-load DB snapshot for task ${taskId}`))
      .catch((err: unknown) =>
        console.error(
          `[AppendLogManager] Failed to save post-load DB snapshot for task ${taskId}:`,
          err
        )
      );

    return result;
  }

  /**
   * Read what is on disk for a note or task, without touching the DB cache or
   * any in-memory state: latest complete snapshot, then logs rolled forward
   * from the snapshot's vector clock (the same disk load the app falls back to).
   *
   * Use it to check a live doc against disk. It is deliberately independent of
   * the DB cache, which is what may be wrong when a live doc is stale.
   * The caller owns (and should destroy) the returned doc.
   */
  async readDiskState(
    sdId: string,
    itemId: string,
    itemKind: 'note' | 'task' | 'channel'
  ): Promise<Y.Doc> {
    const paths =
      itemKind === 'task'
        ? this.getTaskPaths(sdId, itemId)
        : itemKind === 'channel'
          ? this.getChannelPaths(sdId, itemId)
          : this.getNotePaths(sdId, itemId);
    const { doc } = await loadFromDisk({
      snapshotsDir: paths.snapshots,
      logsDir: paths.logs,
      fs: this.fs,
      compressionOptions: this.compressionOptions,
      logTag: 'AppendLogManager',
    });
    return doc;
  }

  /**
   * Load a folder tree from storage.
   */
  async loadFolderTree(sdId: string): Promise<LoadResult> {
    const manager = this.getFolderManager(sdId);
    const paths = this.getFolderPaths(sdId);

    // Try cache first
    const cached = await manager.loadFolderTreeFromCache(sdId, paths);
    if (cached) {
      this.folderVectorClocks.set(sdId, cached.vectorClock);
      return cached;
    }

    // Full load from files
    const result = await manager.loadFolderTree(sdId, paths);
    this.folderVectorClocks.set(sdId, result.vectorClock);
    return result;
  }

  /**
   * Save a note snapshot to the database.
   * Call this periodically or after significant changes.
   * @param vectorClock Optional vector clock to use. If not provided, uses internal tracking.
   */
  async saveNoteSnapshot(
    sdId: string,
    noteId: string,
    encodedState: Uint8Array,
    vectorClock?: VectorClock
  ): Promise<void> {
    const manager = this.getNoteManager(sdId);
    const key = `${sdId}:${noteId}`;
    const clockToUse = vectorClock ?? this.noteVectorClocks.get(key) ?? {};

    await manager.saveDbSnapshot(sdId, noteId, encodedState, clockToUse);
  }

  /**
   * Save a task snapshot to the database.
   * Call this periodically or after significant changes.
   * @param vectorClock Optional vector clock to use. If not provided, uses internal tracking.
   */
  async saveTaskSnapshot(
    sdId: string,
    taskId: string,
    encodedState: Uint8Array,
    vectorClock?: VectorClock
  ): Promise<void> {
    const manager = this.getTaskManager(sdId);
    const key = `${sdId}:${taskId}`;
    const clockToUse = vectorClock ?? this.taskVectorClocks.get(key) ?? {};

    await manager.saveDbSnapshot(sdId, taskId, encodedState, clockToUse);
  }

  /**
   * Save a periodic disk snapshot for a chat channel and clean up old snapshots
   * per the exponential-decay retention policy.
   * This is the cross-device (filesystem) snapshot tier - see saveChannelDbSnapshot
   * for the local-only SQLite cache tier.
   * @param vectorClock Optional vector clock to use. If not provided, uses internal tracking.
   */
  async saveChannelSnapshot(
    sdId: string,
    channelId: string,
    encodedState: Uint8Array,
    vectorClock?: VectorClock
  ): Promise<void> {
    const manager = this.getChannelManager(sdId);
    const paths = this.getChannelPaths(sdId, channelId);
    const key = `${sdId}:${channelId}`;
    const clockToUse = vectorClock ?? this.channelVectorClocks.get(key) ?? {};

    await manager.saveSnapshot(paths, encodedState, clockToUse);
  }

  /**
   * Save a folder tree snapshot to the database.
   */
  async saveFolderSnapshot(sdId: string, doc: Y.Doc): Promise<void> {
    const manager = this.getFolderManager(sdId);
    const vectorClock = this.folderVectorClocks.get(sdId) || {};

    await manager.saveDbSnapshot(sdId, doc, vectorClock);
  }

  /**
   * Write a projects update to the log file.
   * Returns the sequence number of the written update.
   */
  async writeProjectsUpdate(sdId: string, update: Uint8Array): Promise<number> {
    const manager = this.getProjectsManager(sdId);
    const paths = this.getProjectsPaths(sdId);

    const result = await manager.saveUpdate(sdId, paths, update);

    // Update vector clock for projects
    const existingClock = this.projectsVectorClocks.get(sdId) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.projectsVectorClocks.set(sdId, existingClock);

    return result.sequence;
  }

  /**
   * Load projects from storage.
   * First tries DB cache, then falls back to full load from files.
   */
  async loadProjects(sdId: string): Promise<LoadResult> {
    const manager = this.getProjectsManager(sdId);
    const paths = this.getProjectsPaths(sdId);

    // Try cache first
    const cached = await manager.loadProjectsFromCache(sdId, paths);
    if (cached) {
      this.projectsVectorClocks.set(sdId, cached.vectorClock);
      return cached;
    }

    // Full load from files
    const result = await manager.loadProjects(sdId, paths);
    this.projectsVectorClocks.set(sdId, result.vectorClock);
    return result;
  }

  /**
   * Save a projects snapshot to the database.
   */
  async saveProjectsSnapshot(sdId: string, doc: Y.Doc): Promise<void> {
    const manager = this.getProjectsManager(sdId);
    const vectorClock = this.projectsVectorClocks.get(sdId) || {};

    await manager.saveDbSnapshot(sdId, doc, vectorClock);
  }

  /**
   * Write a smart folder update to the log file.
   * Returns the sequence number of the written update.
   */
  async writeSmartFolderUpdate(sdId: string, update: Uint8Array): Promise<number> {
    const manager = this.getSmartFolderManager(sdId);
    const paths = this.getSmartFolderPaths(sdId);

    const result = await manager.saveUpdate(sdId, paths, update);

    // Update vector clock for smart folders
    const existingClock = this.smartFolderVectorClocks.get(sdId) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.smartFolderVectorClocks.set(sdId, existingClock);

    return result.sequence;
  }

  /**
   * Load smart folders from storage.
   * First tries DB cache, then falls back to full load from files.
   */
  async loadSmartFolders(sdId: string): Promise<LoadResult> {
    const manager = this.getSmartFolderManager(sdId);
    const paths = this.getSmartFolderPaths(sdId);

    // Try cache first
    const cached = await manager.loadSmartFoldersFromCache(sdId, paths);
    if (cached) {
      this.smartFolderVectorClocks.set(sdId, cached.vectorClock);
      return cached;
    }

    // Full load from files
    const result = await manager.loadSmartFolders(sdId, paths);
    this.smartFolderVectorClocks.set(sdId, result.vectorClock);
    return result;
  }

  /**
   * Save a smart folders snapshot to the database.
   */
  async saveSmartFolderSnapshot(sdId: string, doc: Y.Doc): Promise<void> {
    const manager = this.getSmartFolderManager(sdId);
    const vectorClock = this.smartFolderVectorClocks.get(sdId) || {};

    await manager.saveDbSnapshot(sdId, doc, vectorClock);
  }

  /**
   * Get the current vector clock for smart folders.
   */
  getSmartFolderVectorClock(sdId: string): VectorClock {
    return this.smartFolderVectorClocks.get(sdId) || {};
  }

  /**
   * Write a reference CRDT update to the log file.
   * Returns the save result with sequence number, offset, and file.
   */
  async writeReferenceUpdate(
    sdId: string,
    referenceId: string,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const manager = this.getReferenceManager(sdId);
    const paths = this.getReferencePaths(sdId, referenceId);

    const result = await manager.saveUpdate(sdId, referenceId, paths, update);

    // Update vector clock for this reference
    const key = `${sdId}:${referenceId}`;
    const existingClock = this.referenceVectorClocks.get(key) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.referenceVectorClocks.set(key, existingClock);

    return result;
  }

  /**
   * Load a reference from storage.
   * First tries DB cache, then falls back to full load from files.
   * Uses sharded paths: {SD}/references/{first}/{second}/{referenceId}/
   */
  async loadReference(sdId: string, referenceId: string): Promise<LoadResult> {
    const manager = this.getReferenceManager(sdId);
    const paths = this.getReferencePaths(sdId, referenceId);

    // Try cache first
    const cached = await manager.loadReferenceFromCache(sdId, referenceId, paths);
    if (cached) {
      return cached;
    }

    // Full load from files (no cache exists)
    const result = await manager.loadReference(sdId, referenceId, paths);

    // Save DB snapshot so the next cold load hits the cache path instead of replaying logs again.
    // Fire-and-forget: don't block the caller, failures are non-fatal (next load just repeats work).
    const encodedState = Y.encodeStateAsUpdate(result.doc);
    void manager
      .saveDbSnapshot(sdId, referenceId, encodedState, result.vectorClock)
      .then(() =>
        console.log(`[AppendLogManager] Saved post-load DB snapshot for reference ${referenceId}`)
      )
      .catch((err: unknown) =>
        console.error(
          `[AppendLogManager] Failed to save post-load DB snapshot for reference ${referenceId}:`,
          err
        )
      );

    return result;
  }

  /**
   * Save a reference snapshot to the database.
   */
  async saveReferenceSnapshot(
    sdId: string,
    referenceId: string,
    encodedState: Uint8Array,
    vectorClock?: VectorClock
  ): Promise<void> {
    const manager = this.getReferenceManager(sdId);
    const vc = vectorClock ?? this.referenceVectorClocks.get(`${sdId}:${referenceId}`) ?? {};
    await manager.saveDbSnapshot(sdId, referenceId, encodedState, vc);
  }

  /**
   * Write a channel CRDT update to the log file.
   * Returns the save result with sequence number, offset, and file.
   */
  async writeChannelUpdate(
    sdId: string,
    channelId: string,
    update: Uint8Array
  ): Promise<SaveUpdateResult> {
    const manager = this.getChannelManager(sdId);
    const paths = this.getChannelPaths(sdId, channelId);

    const result = await manager.saveUpdate(sdId, channelId, paths, update);

    // Update vector clock for this channel
    const key = `${sdId}:${channelId}`;
    const existingClock = this.channelVectorClocks.get(key) || {};
    existingClock[this.instanceId] = {
      sequence: result.sequence,
      offset: result.offset,
      file: result.file,
    };
    this.channelVectorClocks.set(key, existingClock);

    return result;
  }

  /**
   * Load a channel from storage.
   * First tries DB cache, then falls back to full load from files.
   * Uses sharded paths: {SD}/channels/{first}/{second}/{channelId}/
   */
  async loadChannel(sdId: string, channelId: string): Promise<LoadResult> {
    const manager = this.getChannelManager(sdId);
    const paths = this.getChannelPaths(sdId, channelId);
    const key = `${sdId}:${channelId}`;

    // Try cache first
    const cached = await manager.loadChannelFromCache(sdId, channelId, paths);
    if (cached) {
      this.channelVectorClocks.set(key, cached.vectorClock);
      return cached;
    }

    // Full load from files (no cache exists)
    const result = await manager.loadChannel(sdId, channelId, paths);
    this.channelVectorClocks.set(key, result.vectorClock);

    // Save DB snapshot so the next cold load hits the cache path instead of replaying logs again.
    // Fire-and-forget: don't block the caller, failures are non-fatal (next load just repeats work).
    const encodedState = Y.encodeStateAsUpdate(result.doc);
    void manager
      .saveDbSnapshot(sdId, channelId, encodedState, result.vectorClock)
      .then(() =>
        console.log(`[AppendLogManager] Saved post-load DB snapshot for channel ${channelId}`)
      )
      .catch((err: unknown) =>
        console.error(
          `[AppendLogManager] Failed to save post-load DB snapshot for channel ${channelId}:`,
          err
        )
      );

    return result;
  }

  /**
   * Save document state to the database cache (for fast loading).
   * This is the local-only SQLite cache tier - see saveChannelSnapshot for the
   * cross-device filesystem snapshot tier.
   */
  async saveChannelDbSnapshot(
    sdId: string,
    channelId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<void> {
    const manager = this.getChannelManager(sdId);
    await manager.saveDbSnapshot(sdId, channelId, encodedState, vectorClock);
    this.channelVectorClocks.set(`${sdId}:${channelId}`, vectorClock);
  }

  /**
   * Get the current vector clock for a reference.
   */
  getReferenceVectorClock(sdId: string, referenceId: string): VectorClock {
    return this.referenceVectorClocks.get(`${sdId}:${referenceId}`) || {};
  }

  /**
   * Get the current vector clock for a note.
   */
  getNoteVectorClock(sdId: string, noteId: string): VectorClock {
    return this.noteVectorClocks.get(`${sdId}:${noteId}`) || {};
  }

  /**
   * Get the current vector clock for a task.
   */
  getTaskVectorClock(sdId: string, taskId: string): VectorClock {
    return this.taskVectorClocks.get(`${sdId}:${taskId}`) || {};
  }

  /**
   * Get the current vector clock for folders.
   */
  getFolderVectorClock(sdId: string): VectorClock {
    return this.folderVectorClocks.get(sdId) || {};
  }

  /**
   * Get the current vector clock for projects.
   */
  getProjectsVectorClock(sdId: string): VectorClock {
    return this.projectsVectorClocks.get(sdId) || {};
  }

  /**
   * Create a LogSync instance for syncing from other instances.
   */
  createLogSync(callbacks: {
    applyUpdate: (noteId: string, update: Uint8Array) => Promise<void>;
    reloadNote: (noteId: string) => Promise<void>;
    getLoadedNotes: () => string[];
  }): LogSync {
    return new LogSync(this.fs, this.instanceId, callbacks);
  }

  /**
   * Create a filesystem snapshot for a note if none exist on disk.
   * Used during discovery to benefit future loads from any instance.
   * @returns true if a snapshot was created, false if one already exists
   */
  async createNoteFilesystemSnapshotIfMissing(
    sdId: string,
    noteId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<boolean> {
    const paths = this.getNotePaths(sdId, noteId);

    // Check if any snapshots already exist
    const existing = await SnapshotReader.listSnapshotFiles(paths.snapshots, this.fs);
    if (existing.length > 0) return false;

    // Convert VectorClock map to VectorClockEntry[]
    const entries = Object.entries(vectorClock).map(([instanceId, entry]) => ({
      instanceId,
      sequence: entry.sequence,
      offset: entry.offset,
      filename: entry.file,
    }));

    const writeOptions: SnapshotWriteOptions = {
      profileId: this.profileId,
    };
    if (this.compressionOptions?.compress) {
      writeOptions.compress = this.compressionOptions.compress;
    }
    await SnapshotWriter.write(
      paths.snapshots,
      this.instanceId,
      entries,
      encodedState,
      this.fs,
      writeOptions
    );
    return true;
  }

  /**
   * Create a filesystem snapshot for a task if none exist on disk.
   * Used during discovery to benefit future loads from any instance.
   * @returns true if a snapshot was created, false if one already exists
   */
  async createTaskFilesystemSnapshotIfMissing(
    sdId: string,
    taskId: string,
    encodedState: Uint8Array,
    vectorClock: VectorClock
  ): Promise<boolean> {
    const paths = this.getTaskPaths(sdId, taskId);

    // Check if any snapshots already exist
    const existing = await SnapshotReader.listSnapshotFiles(paths.snapshots, this.fs);
    if (existing.length > 0) return false;

    // Convert VectorClock map to VectorClockEntry[]
    const entries = Object.entries(vectorClock).map(([instanceId, entry]) => ({
      instanceId,
      sequence: entry.sequence,
      offset: entry.offset,
      filename: entry.file,
    }));

    const writeOptions: SnapshotWriteOptions = {
      profileId: this.profileId,
    };
    if (this.compressionOptions?.compress) {
      writeOptions.compress = this.compressionOptions.compress;
    }
    await SnapshotWriter.write(
      paths.snapshots,
      this.instanceId,
      entries,
      encodedState,
      this.fs,
      writeOptions
    );
    return true;
  }

  /**
   * Drain all pending write queues across all storage managers without finalizing.
   * Useful for test cleanup where you need writes to settle but don't want to
   * prevent future writes (which finalize/shutdown does).
   */
  async drainWriteQueues(): Promise<void> {
    const drains: Promise<void>[] = [];
    for (const manager of this.noteManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.taskManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.folderManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.projectsManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.smartFolderManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.channelManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    for (const manager of this.referenceManagers.values()) {
      drains.push(manager.drainWriteQueues());
    }
    await Promise.allSettled(drains);
  }

  /**
   * Shutdown the manager, finalizing all log writers.
   */
  async shutdown(): Promise<void> {
    // Finalize all note managers
    for (const manager of this.noteManagers.values()) {
      await manager.finalize();
    }

    // Finalize all task managers
    for (const manager of this.taskManagers.values()) {
      await manager.finalize();
    }

    // Finalize all folder managers
    for (const manager of this.folderManagers.values()) {
      await manager.finalize();
    }

    // Finalize all projects managers
    for (const manager of this.projectsManagers.values()) {
      await manager.finalize();
    }

    // Finalize all smart folder managers
    for (const manager of this.smartFolderManagers.values()) {
      await manager.finalize();
    }

    // Finalize all channel managers
    for (const manager of this.channelManagers.values()) {
      await manager.finalize();
    }

    // Finalize all reference managers
    for (const manager of this.referenceManagers.values()) {
      await manager.finalize();
    }
  }

  /**
   * Get the instance ID.
   */
  getInstanceId(): string {
    return this.instanceId;
  }
}
