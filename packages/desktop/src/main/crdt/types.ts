/**
 * CRDT Manager Types
 */

import type * as Y from 'yjs';

/**
 * Sync event for the sync event viewer
 */
export interface SyncEvent {
  id: string;
  timestamp: number;
  noteId: string;
  direction: 'outgoing' | 'incoming';
  instanceId: string;
  summary: string;
  sequence: number;
  updateSize: number;
}

/**
 * Document state in memory
 */
export interface DocumentState {
  snapshot: import('@shared/storage').DocumentSnapshot; // Encapsulated Y.Doc + VectorClock
  noteDoc: import('@shared/crdt').NoteDoc; // NoteDoc wrapper with metadata methods
  noteId: string;
  sdId: string; // Storage Directory ID for this note
  isTask: boolean; // Whether this is a task (true) or note (false) - used for routing to correct storage
  refCount: number; // Number of renderer windows using this document
  lastModified: number;
  // Edit rate tracking for adaptive snapshot frequency
  editCount: number; // Number of edits since last snapshot check
  lastSnapshotCheck: number; // Timestamp of last snapshot check
  lastSnapshotCreated: number; // Timestamp of last snapshot created
  snapshotInProgress?: boolean; // Flag to prevent concurrent snapshot creation
}

/**
 * Adaptive-snapshot edit-rate tracking fields, shared shape between
 * ChannelDocState (below) and CRDTManagerImpl's channelSnapshotTracking map,
 * which persists these across a channel's full unload/reload cycles.
 */
export interface SnapshotTrackingState {
  editCount: number;
  lastSnapshotCheck: number;
  lastSnapshotCreated: number;
}

/**
 * In-memory chat channel document state, tracked the same way as DocumentState
 * above but for the separate channelDocs map (chatChannel has its own ref-counted
 * lifecycle, independent of notes/tasks - see crdt-manager.ts's loadChannel).
 */
export interface ChannelDocState {
  doc: import('@shared/crdt').ChannelDoc;
  sdId: string; // Storage Directory ID for this channel
  refCount: number; // Number of consumers (windows, CLI calls) using this document
  // Edit rate tracking for adaptive snapshot frequency - same semantics as DocumentState
  editCount: number;
  lastSnapshotCheck: number;
  lastSnapshotCreated: number;
  snapshotInProgress?: boolean;
}

/**
 * CRDT Manager interface
 */
export interface CRDTManager {
  /**
   * Load a note's CRDT document into memory
   * @param noteId Note ID
   * @param sdId Storage Directory ID (optional, will be extracted from metadata if not provided)
   * @param isTask Whether this is a task (optional - will be determined from database if not provided)
   * @returns The Yjs document
   */
  loadNote(noteId: string, sdId?: string, isTask?: boolean): Promise<Y.Doc>;

  /**
   * Unload a note from memory (decrements ref count)
   * @param noteId Note ID
   */
  unloadNote(noteId: string): Promise<void>;

  /**
   * Force unload a note from memory, ignoring ref count.
   * Use this when you need to guarantee the document is removed from memory,
   * such as when reloading from CRDT logs.
   * @param noteId Note ID
   * @param options Optional settings
   * @param options.skipSnapshot If true, don't create a snapshot before unloading
   */
  forceUnloadNote(noteId: string, options?: { skipSnapshot?: boolean }): void;

  /**
   * Apply an update to a note's CRDT
   * @param noteId Note ID
   * @param update Yjs update bytes
   * @param skipTimestampUpdate If true, don't update the note's modified timestamp
   */
  applyUpdate(noteId: string, update: Uint8Array, skipTimestampUpdate?: boolean): Promise<void>;

  /**
   * Get a note's current CRDT document (if loaded)
   * @param noteId Note ID
   * @returns The Yjs document or undefined
   */
  getDocument(noteId: string): Y.Doc | undefined;

  /**
   * Get a note's NoteDoc wrapper (if loaded)
   * @param noteId Note ID
   * @returns The NoteDoc instance or undefined
   */
  getNoteDoc(noteId: string): import('@shared/crdt').NoteDoc | undefined;

  /**
   * Load a chat channel's CRDT document into memory (ref-counted, same
   * lifecycle as loadNote/unloadNote). Every call must be paired with a
   * later unloadChannel(), ideally from a finally block.
   * @param channelId Channel ID
   * @param sdId Storage Directory ID
   * @returns The Yjs document
   */
  loadChannel(channelId: string, sdId: string): Promise<Y.Doc>;

  /**
   * Unload a chat channel from memory (decrements ref count)
   * @param channelId Channel ID
   */
  unloadChannel(channelId: string): Promise<void>;

  /**
   * Get a chat channel's ChannelDoc wrapper (if loaded)
   * @param channelId Channel ID
   * @returns The ChannelDoc instance or undefined
   */
  getChannelDoc(channelId: string): import('@shared/crdt').ChannelDoc | undefined;

  /**
   * Reload a chat channel CRDT document for cross-instance sync.
   * Called by ActivitySync when a 'chat-channel' activity entry is detected.
   * @param channelId The channel ID
   * @param sdId Storage Directory ID
   */
  reloadChannel(channelId: string, sdId: string): Promise<void>;

  /**
   * Get a note's vector clock (if loaded)
   * Returns the vector clock from the in-memory document snapshot
   * @param noteId Note ID
   * @returns The vector clock or undefined if note not loaded
   */
  getVectorClock(
    noteId: string
  ): Record<string, { sequence: number; offset: number; file: string }> | undefined;

  /**
   * Sync a note from other instances using incremental CRDT updates
   * This is much faster than reloadNote() because it only applies new changes
   * without destroying/recreating the document
   * @param noteId Note ID
   * @param sdId Storage Directory ID (optional, will use note's existing SD if not provided)
   */
  syncFromOtherInstances(noteId: string, sdId?: string): Promise<void>;

  /**
   * Load a folder tree document for an SD
   * @param sdId Sync Directory ID
   * @returns Promise resolving to the FolderTreeDoc instance
   */
  loadFolderTree(sdId: string): Promise<import('@shared/crdt').FolderTreeDoc>;

  /**
   * Get the loaded folder tree for an SD
   * @param sdId Sync Directory ID
   * @returns The FolderTreeDoc instance or undefined
   */
  getFolderTree(sdId: string): import('@shared/crdt').FolderTreeDoc | undefined;

  /**
   * Wait for the folder tree's most recently triggered disk write to finish.
   * The doc's 'update' listener persists fire-and-forget; callers that mutate
   * the folder tree and need the write to survive a crash/restart before
   * resolving (e.g. IPC handlers) must await this afterward.
   * @param sdId Sync Directory ID
   */
  flushFolderTreeWrite(sdId: string): Promise<void>;

  /**
   * Reload a folder tree from disk, merging with existing in-memory state
   * Used for cross-instance sync when another instance updates the folder tree
   * @param sdId Sync Directory ID
   */
  reloadFolderTree(sdId: string): Promise<void>;

  /**
   * Remove an SD's folder tree from the in-memory cache.
   * Called when an SD is deleted so re-adding it reloads from disk.
   * @param sdId Sync Directory ID
   */
  removeFolderTree(sdId: string): void;

  /**
   * Remove an SD's projects doc from the in-memory cache.
   * Called when an SD is deleted to prevent in-flight loads from writing back.
   */
  removeProjectsDoc(sdId: string): void;

  /**
   * Remove an SD's smart folder doc from the in-memory cache.
   * Called when an SD is deleted to prevent in-flight loads from writing back.
   */
  removeSmartFolderDoc(sdId: string): void;

  /**
   * Load a reference CRDT document for cross-instance sync.
   * Called by ActivitySync when a 'reference' activity entry is detected.
   * @param referenceId The reference ID
   * @param sdId Storage Directory ID
   */
  reloadReference(referenceId: string, sdId: string): Promise<void>;

  /**
   * Load a ReferenceDoc into memory and return it.
   * Used by IPC handlers for write operations.
   * @param sdId Storage Directory ID
   * @param referenceId Reference ID
   */
  loadReferenceDoc(
    sdId: string,
    referenceId: string
  ): Promise<import('@notecove/shared').ReferenceDoc>;

  /**
   * Get a loaded ReferenceDoc (if in memory).
   * @param referenceId Reference ID
   */
  getReferenceDoc(referenceId: string): import('@notecove/shared').ReferenceDoc | undefined;

  /**
   * Load a projects document for an SD
   * @param sdId Sync Directory ID
   * @returns Promise resolving to the ProjectsDoc instance
   */
  loadProjectsDoc(sdId: string): Promise<import('@shared/crdt').ProjectsDoc>;

  /**
   * Get the loaded projects doc for an SD
   * @param sdId Sync Directory ID
   * @returns The ProjectsDoc instance or undefined
   */
  getProjectsDoc(sdId: string): import('@shared/crdt').ProjectsDoc | undefined;

  /**
   * Reload projects from disk, merging with existing in-memory state
   * Used for cross-instance sync when another instance updates projects
   * @param sdId Sync Directory ID
   */
  reloadProjects(sdId: string): Promise<void>;

  /**
   * Force sync of projects CRDT to SQLite cache
   * Use this when you need to ensure cache is up-to-date before reading
   * @param sdId Sync Directory ID
   * @returns Promise that resolves when sync is complete
   */
  syncProjectsToCache(sdId: string): Promise<void>;

  /** Flush the incremental update produced since stateVectorBefore to disk. */
  persistProjectsToDisk(sdId: string, stateVectorBefore: Uint8Array): Promise<void>;

  /**
   * Load a smart folder document for an SD
   * @param sdId Sync Directory ID
   * @returns Promise resolving to the SmartFolderDoc instance
   */
  loadSmartFolderDoc(sdId: string): Promise<import('@notecove/shared').SmartFolderDoc>;

  /**
   * Get the loaded smart folder doc for an SD
   * @param sdId Sync Directory ID
   * @returns The SmartFolderDoc instance or undefined
   */
  getSmartFolderDoc(sdId: string): import('@notecove/shared').SmartFolderDoc | undefined;

  /**
   * Reload smart folders from disk, merging with existing in-memory state
   * Used for cross-instance sync when another instance updates smart folders
   * @param sdId Sync Directory ID
   */
  reloadSmartFolders(sdId: string): Promise<void>;

  /**
   * Force sync of smart folders CRDT to SQLite cache
   * @param sdId Sync Directory ID
   */
  syncSmartFoldersToCache(sdId: string): Promise<void>;

  /**
   * Set the deletion logger callback for cross-instance purge discovery.
   * When syncProjectsToDb encounters a purged project, it records tombstones
   * for the project's tasks before deleting them.
   */
  setDeletionLoggerCallback(
    callback: (sdId: string) => import('@notecove/shared').DeletionLogger | undefined
  ): void;

  /**
   * Set the activity logger for a specific SD
   * @param sdId Storage Directory ID
   * @param logger Activity logger instance
   */
  setActivityLogger(sdId: string, logger: import('@shared/storage').ActivityLogger): void;

  /**
   * Record activity for a note that was moved to this SD from another SD.
   * This notifies other instances (on other machines) that a new note exists
   * in this SD, so they can discover and import it.
   * @param noteId The note ID
   * @param targetSdId The target SD where the note was moved to
   */
  recordMoveActivity(noteId: string, targetSdId: string): Promise<void>;

  /**
   * Load a note for import/discovery — lightweight path without DocumentSnapshot.
   * Returns raw Y.Doc + vectorClock. Caller must destroy doc when done.
   * Does NOT register update handlers or track in documents map.
   * @param noteId Note ID
   * @param sdId Storage Directory ID
   * @returns Raw doc, vectorClock, and whether the item is a task
   */
  loadNoteForImport(
    noteId: string,
    sdId: string,
    isTask?: boolean
  ): Promise<{
    doc: Y.Doc;
    vectorClock: import('@shared/storage/note-storage-manager').VectorClock;
    isTask: boolean;
  }>;

  /**
   * Save DB cache + filesystem snapshot after importing a note.
   * Called during discovery to speed up future loads.
   * @param sdId Storage Directory ID
   * @param noteId Note ID
   * @param doc The Y.Doc to snapshot
   * @param vectorClock The vector clock from storage
   * @param isTask Whether this item is a task
   */
  saveImportSnapshot(
    sdId: string,
    noteId: string,
    doc: Y.Doc,
    vectorClock: import('@shared/storage/note-storage-manager').VectorClock,
    isTask: boolean
  ): Promise<void>;

  /**
   * Reload a note from disk (re-apply all updates)
   * @param noteId Note ID
   */
  reloadNote(noteId: string): Promise<void>;

  /**
   * Get all loaded note IDs
   * @returns Array of note IDs
   */
  getLoadedNotes(): string[];

  /**
   * Check if a CRDT log file exists for a given item and instance with expected sequence.
   * Used by ActivitySync to verify the CRDT log has synced before triggering reload.
   * @param itemId Item ID (note, task, folder, or project)
   * @param sdId Storage Directory ID
   * @param instanceId Instance ID to check for
   * @param expectedSequence The sequence number from the activity log
   * @param itemType Type of item ('note', 'task', 'folder', 'project')
   * @returns true if a .crdtlog file exists with at least the expected sequence
   */
  checkCRDTLogExists(
    itemId: string,
    sdId: string,
    instanceId: string,
    expectedSequence: number,
    itemType?: import('@shared/storage').ActivityItemType
  ): Promise<boolean>;

  /**
   * Wait for all pending CRDT updates to complete
   * This is critical before unloading a note to ensure all changes are persisted to disk
   * @param noteId The note ID
   * @returns Promise that resolves when all pending updates are complete
   */
  waitForPendingUpdates(noteId: string): Promise<void>;

  /**
   * Flush all pending updates to disk
   * Should be called before shutdown to ensure all writes complete
   * @returns Promise that resolves when all pending updates are written
   */
  flush(): Promise<void>;

  /**
   * Get count of notes that have unsaved edits needing snapshots
   * Used to determine if shutdown progress UI should be shown
   * @returns Number of notes with pending edits
   */
  getPendingSnapshotCount(): number;

  /**
   * Create snapshots for all loaded documents with unsaved edits
   * Should be called during graceful shutdown
   * @param onProgress Optional callback for progress reporting (current, total)
   * @returns Promise that resolves when all snapshots are created
   */
  flushSnapshots(onProgress?: (current: number, total: number) => void): Promise<void>;

  /**
   * Mark a note as dirty so flushSnapshots() will persist its current in-memory state.
   * Use this after directly calling noteDoc.updateMetadata() from the main process
   * (outside the normal IPC edit path that increments editCount automatically).
   */
  markDirty(noteId: string): void;

  /**
   * Clean up all documents and resources
   * Should be called after flush() during graceful shutdown
   */
  destroy(): void;

  /**
   * Apply a peer-received Yjs update to a loaded note/task doc.
   * Uses 'peer' origin so the update is broadcast but NOT written to disk.
   * No-op if the doc is not currently loaded.
   */
  applyPeerUpdateIfLoaded(itemId: string, update: Uint8Array): Promise<void>;

  /**
   * Inject the PeerPendingUpdatesRepository so CRDTManager can query pending
   * peer updates on doc load. Called once during app startup after the repository
   * is constructed.
   */
  setPeerPendingUpdatesRepository(
    repo: import('../database/peer-pending-updates-repository').PeerPendingUpdatesRepository
  ): void;

  /**
   * Sweep peer_pending_updates for all items that have pending rows, deleting
   * rows whose sequences are now confirmed in the SD files. Run once at startup
   * after all SDs are loaded, to handle updates received via MPC before iCloud
   * delivered the corresponding .crdtlog files.
   */
  runStartupSweep(): Promise<void>;

  /**
   * Set the broadcast callback for sending updates to renderer windows
   * @param callback Function that broadcasts updates to renderers
   */
  setBroadcastCallback(callback: (noteId: string, update: Uint8Array) => void): void;

  /**
   * Set the comment observer for live comment sync.
   * This should be called after the manager is created, once the broadcast function is available.
   * @param observer The CRDTCommentObserver instance
   */
  setCommentObserver(observer: import('./crdt-comment-observer').CRDTCommentObserver): void;

  /**
   * Set the callback for notifying when a note's modified timestamp is updated
   * This is called when note content changes (via applyUpdate)
   * @param callback Function that receives noteId and new modified timestamp
   */
  setModifiedUpdateCallback(callback: (noteId: string, modified: number) => void): void;

  /**
   * Get sync events for a note (for the sync event viewer)
   * Returns the most recent events, newest first
   * @param noteId Note ID
   * @returns Array of sync events
   */
  getSyncEvents(noteId: string): SyncEvent[];

  /**
   * Set callback for sync event notifications (for live updates)
   * @param callback Function called when a new sync event occurs
   */
  setSyncEventCallback(callback: (event: SyncEvent) => void): void;
}
