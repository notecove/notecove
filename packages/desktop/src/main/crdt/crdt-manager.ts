/**
 * CRDT Manager Implementation
 *
 * Manages in-memory Yjs documents for notes.
 * All renderer windows connect to the same in-memory document via IPC.
 */

import * as Y from 'yjs';
import type { CRDTManager, DocumentState, SyncEvent } from './types';
import { NoteDoc, FolderTreeDoc, ProjectsDoc } from '@shared/crdt';
import { DocumentSnapshot } from '@shared/storage';
import type { AppendLogManager } from '@shared/storage';
import type { VectorClock } from '@shared/storage/note-storage-manager';
import type { FolderData } from '@shared/types';
import type { ActivityItemType } from '@shared/storage';
import { getCRDTMetrics } from '../telemetry/crdt-metrics';
import { CRDTCommentObserver } from './crdt-comment-observer';
import { generateBase32Id } from '@shared/utils';
import type { SqliteDatabase } from '../database/database';

export class CRDTManagerImpl implements CRDTManager {
  private documents = new Map<string, DocumentState>();
  private folderTrees = new Map<string, FolderTreeDoc>();
  private projectsDocs = new Map<string, ProjectsDoc>();
  private activityLoggers = new Map<string, import('@shared/storage').ActivityLogger>();
  private snapshotCheckTimer: NodeJS.Timeout | undefined;
  // Track pending update writes for graceful shutdown
  private pendingUpdates = new Set<Promise<unknown>>();
  // Callback to broadcast updates to renderer windows
  private broadcastCallback?: (noteId: string, update: Uint8Array) => void;
  // Observer for comment CRDT changes (enables live sync)
  private commentObserver?: CRDTCommentObserver;
  // Callback to notify when a note's modified timestamp is updated
  private modifiedUpdateCallback?: (noteId: string, modified: number) => void;
  // Sync event storage for the sync event viewer (circular buffer per note)
  private syncEvents = new Map<string, SyncEvent[]>();
  private static readonly MAX_SYNC_EVENTS_PER_NOTE = 100;
  // Callback for live sync event notifications
  private syncEventCallback?: (event: SyncEvent) => void;
  // Operation queues for serializing applyUpdate() calls per note
  // This prevents race conditions where concurrent IPC calls could cause sequence violations
  private applyUpdateQueues = new Map<string, Promise<void>>();
  // Operation queues for serializing folder tree reloads per SD
  // Prevents concurrent reloads from interfering with each other
  private folderReloadQueues = new Map<string, Promise<void>>();
  // Operation queues for serializing loadNote() calls per note
  // Prevents concurrent loads of the same note
  private loadNoteQueues = new Map<string, Promise<Y.Doc>>();

  constructor(
    private storageManager: AppendLogManager,
    private database?: SqliteDatabase
  ) {
    // Start periodic snapshot checker (every 10 minutes)
    this.startPeriodicSnapshotChecker();
    // Note: GC is deferred per STORAGE-FORMAT-DESIGN.md
  }

  /**
   * Set the broadcast callback for sending updates to renderer windows
   */
  setBroadcastCallback(callback: (noteId: string, update: Uint8Array) => void): void {
    this.broadcastCallback = callback;
  }

  /**
   * Set the comment observer for live comment sync.
   * This should be called after the manager is created, once the broadcast function is available.
   */
  setCommentObserver(observer: CRDTCommentObserver): void {
    this.commentObserver = observer;

    // Register any already-loaded notes with the new observer
    for (const [noteId, state] of this.documents) {
      observer.registerNote(noteId, state.noteDoc);
    }
  }

  /**
   * Set the callback for notifying when a note's modified timestamp is updated
   * This is called when note content changes (via applyUpdate)
   */
  setModifiedUpdateCallback(callback: (noteId: string, modified: number) => void): void {
    this.modifiedUpdateCallback = callback;
  }

  /**
   * Set callback for sync event notifications (for live updates in UI)
   */
  setSyncEventCallback(callback: (event: SyncEvent) => void): void {
    this.syncEventCallback = callback;
  }

  /**
   * Get sync events for a note (newest first)
   */
  getSyncEvents(noteId: string): SyncEvent[] {
    return [...(this.syncEvents.get(noteId) ?? [])].reverse();
  }

  /**
   * Record a sync event (internal helper)
   */
  private recordSyncEvent(
    noteId: string,
    direction: 'outgoing' | 'incoming',
    instanceId: string,
    summary: string,
    sequence: number,
    updateSize: number
  ): void {
    const event: SyncEvent = {
      id: generateBase32Id(),
      timestamp: Date.now(),
      noteId,
      direction,
      instanceId,
      summary,
      sequence,
      updateSize,
    };

    // Get or create event array for this note
    let events = this.syncEvents.get(noteId);
    if (!events) {
      events = [];
      this.syncEvents.set(noteId, events);
    }

    // Add event and trim to max size
    events.push(event);
    if (events.length > CRDTManagerImpl.MAX_SYNC_EVENTS_PER_NOTE) {
      events.shift(); // Remove oldest
    }

    // Notify callback for live updates
    if (this.syncEventCallback) {
      this.syncEventCallback(event);
    }
  }

  /**
   * Broadcast an update to all renderer windows
   */
  private broadcastUpdate(noteId: string, update: Uint8Array): void {
    if (this.broadcastCallback) {
      this.broadcastCallback(noteId, update);
    }
  }

  /**
   * Notify that a note's modified timestamp was updated
   */
  private notifyModifiedUpdate(noteId: string, modified: number): void {
    if (this.modifiedUpdateCallback) {
      this.modifiedUpdateCallback(noteId, modified);
    }
  }

  async loadNote(noteId: string, sdId?: string, isTask?: boolean): Promise<Y.Doc> {
    const existing = this.documents.get(noteId);

    if (existing) {
      // Document already loaded, increment ref count
      existing.refCount++;
      console.log(
        `[CRDT Manager] Note ${noteId} already loaded, refCount now: ${existing.refCount}`
      );
      return existing.snapshot.getDoc();
    }

    // Check if there's already a load in progress for this note
    const existingLoad = this.loadNoteQueues.get(noteId);
    if (existingLoad) {
      console.log(
        `[CRDT Manager] Note ${noteId} is already being loaded, waiting for in-progress load...`
      );
      return await existingLoad;
    }

    console.log(`[CRDT Manager] Cold loading note ${noteId} from storage`);

    // Create a promise for the load operation and store it in the queue
    const loadPromise = (async (): Promise<Y.Doc> => {
      try {
        // Track cold load time
        const loadStartTime = Date.now();

        // If sdId not provided, try to determine it from existing updates
        const noteSdId = sdId ?? (await this.getNoteSdId(noteId));

        // Check if this is a task (Phase 4: separate task storage)
        // If caller provided isTask hint, use it (avoids database query during first-time sync)
        // Otherwise query database to determine item type
        const itemIsTask = isTask ?? (await this.isTask(noteId));

        // Load from storage with retry logic for transient errors
        // (e.g., truncated files during cloud sync)
        const snapshot = await this.loadNoteWithRetry(noteSdId, noteId, itemIsTask);

        // Create NoteDoc wrapper using the snapshot's doc
        const noteDoc = new NoteDoc(noteId, snapshot.getDoc());
        const doc = snapshot.getDoc();

        // Store document state
        const now = Date.now();
        this.documents.set(noteId, {
          snapshot,
          noteDoc,
          noteId,
          sdId: noteSdId,
          isTask: itemIsTask,
          refCount: 1,
          lastModified: now,
          editCount: 0,
          lastSnapshotCheck: now,
          lastSnapshotCreated: now,
          snapshotInProgress: false, // Prevents concurrent snapshots
        });

        // Register with comment observer for live sync
        if (this.commentObserver) {
          this.commentObserver.registerNote(noteId, noteDoc);
        }

        // Set up update listener to write changes to disk
        doc.on('update', (update: Uint8Array, origin: unknown) => {
          // Skip handling if this update came from reload (to avoid duplicate writes)
          // The updates from reload are already on disk, we just need to broadcast them
          if (origin === 'reload') {
            // Broadcast to renderer windows
            this.broadcastUpdate(noteId, update);
            return;
          }

          // Skip handling if this update came from applyUpdate() via IPC
          // The update was already written to disk by applyUpdate(), so we don't need to
          // call handleUpdate() which would write it again (double-write bug fix)
          if (origin === 'ipc') {
            // Don't broadcast here - applyUpdate() handles broadcasting after the write completes
            return;
          }

          // Skip handling if this update came from syncFromOtherInstances()
          // The update was loaded from storage (already on disk) and applied incrementally.
          // handleUpdate() would fail with sequence violations because the incremental update
          // is a combined Y.js update, not individual log records with valid sequence numbers.
          // Broadcasting is handled by syncFromOtherInstances() itself.
          if (origin === 'sync') {
            return;
          }

          const updatePromise = this.handleUpdate(noteId, update)
            .then(() => {
              // Broadcast to all windows and web clients after successful disk write
              this.broadcastUpdate(noteId, update);
            })
            .catch((error: Error) => {
              console.error(`Failed to handle update for note ${noteId}:`, error);
            })
            .finally(() => {
              // Remove from pending set when complete
              this.pendingUpdates.delete(updatePromise);
            });

          // Track this update for graceful shutdown
          this.pendingUpdates.add(updatePromise);
        });

        // Record cold load metrics
        const loadDuration = Date.now() - loadStartTime;
        getCRDTMetrics().recordColdLoad(loadDuration, { note_id: noteId, sd_id: noteSdId });

        return doc;
      } finally {
        // Clean up queue entry when done (success or error)
        this.loadNoteQueues.delete(noteId);
      }
    })();

    // Store the load promise so concurrent calls wait for it
    this.loadNoteQueues.set(noteId, loadPromise);

    return loadPromise;
  }

  async unloadNote(noteId: string): Promise<void> {
    const state = this.documents.get(noteId);

    if (!state) {
      return;
    }

    state.refCount--;

    // Only actually unload if no more windows are using it
    if (state.refCount <= 0) {
      // CRITICAL: Wait for pending updates to complete before unloading
      // This ensures metadata writes from initializeNote() finish before destroying the doc
      if (this.pendingUpdates.size > 0) {
        console.log(
          `[CRDT Manager] unloadNote ${noteId}: waiting for ${this.pendingUpdates.size} pending update(s)`
        );
        await Promise.all(this.pendingUpdates);
        console.log(`[CRDT Manager] unloadNote ${noteId}: pending updates complete`);
      }

      // Check if we should create a snapshot before unloading
      this.checkAndCreateSnapshot(noteId);

      // Unregister from comment observer
      if (this.commentObserver) {
        this.commentObserver.unregisterNote(noteId);
      }

      state.snapshot.destroy();
      this.documents.delete(noteId);
    }
  }

  forceUnloadNote(noteId: string, options?: { skipSnapshot?: boolean }): void {
    const state = this.documents.get(noteId);

    if (!state) {
      return;
    }

    console.log(`[CRDT Manager] Force unloading note ${noteId} (refCount was ${state.refCount})`);

    // Check if we should create a snapshot before unloading
    // Skip snapshot if requested (e.g., when reloading from CRDT logs)
    if (!options?.skipSnapshot) {
      this.checkAndCreateSnapshot(noteId);
    }

    // Unregister from comment observer
    if (this.commentObserver) {
      this.commentObserver.unregisterNote(noteId);
    }

    // Force cleanup regardless of refCount
    state.snapshot.destroy();
    this.documents.delete(noteId);
  }

  /**
   * Load a note for import/discovery — lightweight path without DocumentSnapshot.
   * Returns raw Y.Doc + vectorClock. Caller must destroy doc when done.
   * Does NOT register update handlers or track in documents map.
   */
  async loadNoteForImport(
    noteId: string,
    sdId: string
  ): Promise<{ doc: Y.Doc; vectorClock: VectorClock; isTask: boolean }> {
    const isTask = await this.isTask(noteId);
    const loadResult = isTask
      ? await this.storageManager.loadTask(sdId, noteId)
      : await this.storageManager.loadNote(sdId, noteId);
    return { doc: loadResult.doc, vectorClock: loadResult.vectorClock, isTask };
  }

  /**
   * Save DB cache + filesystem snapshot after importing a note.
   * Called during discovery to speed up future loads.
   */
  async saveImportSnapshot(
    sdId: string,
    noteId: string,
    doc: Y.Doc,
    vectorClock: VectorClock,
    isTask: boolean
  ): Promise<void> {
    const encodedState = Y.encodeStateAsUpdate(doc);

    // Save DB cache
    if (isTask) {
      await this.storageManager.saveTaskSnapshot(sdId, noteId, encodedState, vectorClock);
    } else {
      await this.storageManager.saveNoteSnapshot(sdId, noteId, encodedState, vectorClock);
    }

    // Create filesystem snapshot if missing
    try {
      if (isTask) {
        await this.storageManager.createTaskFilesystemSnapshotIfMissing(
          sdId,
          noteId,
          encodedState,
          vectorClock
        );
      } else {
        await this.storageManager.createNoteFilesystemSnapshotIfMissing(
          sdId,
          noteId,
          encodedState,
          vectorClock
        );
      }
    } catch (error) {
      console.warn(`[CRDT Manager] Failed to create filesystem snapshot for ${noteId}:`, error);
    }
  }

  async applyUpdate(
    noteId: string,
    update: Uint8Array,
    skipTimestampUpdate?: boolean
  ): Promise<void> {
    const state = this.documents.get(noteId);

    if (!state) {
      throw new Error(`Note ${noteId} not loaded`);
    }

    console.log(`[CRDT Manager] Applying update to note ${noteId}, size: ${update.length} bytes`);

    // Chain this operation after any pending operations for this note.
    // This ensures concurrent applyUpdate calls are serialized, preventing
    // sequence violations when writes complete out of order.
    const previousOp = this.applyUpdateQueues.get(noteId) ?? Promise.resolve();

    // Create the current operation that chains onto the previous one.
    // Use .then() to ensure previous errors don't break the chain.
    const currentOp = previousOp.then(
      () => this.executeApplyUpdate(noteId, state, update, skipTimestampUpdate),
      () => this.executeApplyUpdate(noteId, state, update, skipTimestampUpdate)
    );

    // Store the "sanitized" version that always resolves (for chaining subsequent operations)
    const sanitizedOp = currentOp.catch(() => {
      // Swallow error for the chain - the actual error is propagated to the caller
    });
    this.applyUpdateQueues.set(noteId, sanitizedOp);

    // Check for snapshot AFTER this specific operation completes
    // The snapshot will chain on whatever is currently in the queue
    void sanitizedOp.finally(() => {
      void this.checkAndCreateSnapshot(noteId);
    });

    // Clean up queue entry after completion to prevent memory leak
    // This must happen AFTER scheduling the snapshot check
    void sanitizedOp.finally(() => {
      if (this.applyUpdateQueues.get(noteId) === sanitizedOp) {
        this.applyUpdateQueues.delete(noteId);
      }
    });

    // Return the actual operation promise (can reject) so callers get errors
    return currentOp;
  }

  /**
   * Execute the actual applyUpdate logic.
   * This is separated from applyUpdate() to enable operation queuing.
   */
  private async executeApplyUpdate(
    noteId: string,
    state: DocumentState,
    update: Uint8Array,
    skipTimestampUpdate?: boolean
  ): Promise<void> {
    // Capture snapshot BEFORE applying update to detect no-op updates
    // (e.g., TipTap initialization updates that don't actually change the Y.js document)
    // We use Y.snapshot() (not Y.encodeStateVector()) because the state vector only
    // tracks insertions. Deletions in Y.js mark existing items as deleted (tombstones)
    // without changing the state vector. Y.snapshot() includes both the state vector
    // AND the delete set, so it correctly detects deletions as real changes.
    const doc = state.snapshot.getDoc();
    const snapBefore = Y.encodeSnapshot(Y.snapshot(doc));

    // Write update to disk first to get sequence information
    // Returns true if the update actually changed the document state
    const writePromise = (async (): Promise<boolean> => {
      try {
        // Determine item type for logging (Phase 4: separate task storage)
        const itemType = state.isTask ? 'task' : 'note';

        // Write update to disk using the appropriate storage method based on item type
        const saveResult = state.isTask
          ? await this.storageManager.writeTaskUpdate(state.sdId, noteId, update)
          : await this.storageManager.writeNoteUpdate(state.sdId, noteId, update);

        // Apply update to snapshot with strict sequencing
        // Pass 'ipc' origin so the doc.on('update') listener knows this update
        // came from applyUpdate() and should NOT call handleUpdate() (which would double-write)
        const instanceId = this.storageManager.getInstanceId();
        state.snapshot.applyUpdate(
          update,
          instanceId,
          saveResult.sequence,
          saveResult.offset,
          saveResult.file,
          'ipc' // Origin marker to prevent double writes
        );

        // Check if we should skip the timestamp update:
        // 1. If explicitly requested (e.g., TipTap initialization during loading)
        // 2. If the update didn't actually change the Y.js document state
        if (skipTimestampUpdate) {
          console.log(
            `[CRDT Manager] Update for note ${noteId} - skipTimestampUpdate requested, skipping timestamp update`
          );
          return false;
        }

        const snapAfter = Y.encodeSnapshot(Y.snapshot(doc));
        const stateChanged =
          snapBefore.length !== snapAfter.length ||
          !snapBefore.every((byte, i) => byte === snapAfter[i]);

        if (!stateChanged) {
          console.log(
            `[CRDT Manager] Update for note ${noteId} was a no-op (snapshot unchanged), skipping timestamp update`
          );
          return false; // Signal that this was a no-op update
        }

        const now = Date.now();
        state.lastModified = now;
        state.editCount++; // Track edits for adaptive snapshot frequency

        // Record sync event for the event viewer (local edit via IPC)
        this.recordSyncEvent(
          noteId,
          'outgoing',
          instanceId,
          `Local edit (${update.length} bytes)`,
          saveResult.sequence,
          update.length
        );

        // Record activity for cross-instance sync using the correct SD's activity logger
        const activityLogger = this.activityLoggers.get(state.sdId);
        if (activityLogger) {
          try {
            console.log(
              `[CRDT Manager] Recording activity for ${itemType} ${noteId} in SD ${state.sdId} (sequence: ${saveResult.sequence})`
            );
            // Use the new recordActivity() method with item type (Phase 4: activity log format)
            await activityLogger.recordActivity(itemType, noteId, saveResult.sequence);
          } catch (error) {
            // Don't let activity logging errors break the update
            console.error(
              `[CRDT Manager] Failed to record activity for ${itemType} ${noteId}:`,
              error
            );
          }
        } else {
          console.warn(
            `[CRDT Manager] No activity logger found for SD ${state.sdId} when updating ${itemType} ${noteId}`
          );
          console.warn(
            `[CRDT Manager] Available loggers:`,
            Array.from(this.activityLoggers.keys())
          );
        }

        return true; // Signal that this was a real update
      } catch (error) {
        console.error(`Failed to handle update for note ${noteId}:`, error);
        throw error; // Re-throw to propagate error to caller
      }
    })();

    // Track this update for graceful shutdown
    this.pendingUpdates.add(writePromise);

    try {
      const stateChanged = await writePromise;
      console.log(`[CRDT Manager] Update written to disk for note ${noteId}`);

      // Broadcast update to renderer windows so they can apply it
      // This is critical for web→desktop sync
      this.broadcastUpdate(noteId, update);

      // Only update timestamps for real user edits, not TipTap initialization updates
      if (!stateChanged) {
        return;
      }

      // Update modified timestamp
      // This allows the note list to reorder based on recent edits
      const now = Date.now();

      // Update CRDT metadata (syncs to other machines)
      // NOTE: We intentionally do NOT use 'ipc' origin here because we WANT
      // this metadata update to be written to disk. The 'ipc' origin is only
      // for incoming renderer updates (to prevent double-writes), not for
      // updates we generate ourselves.
      state.noteDoc.updateMetadata({ modified: now });

      // Update database cache
      if (this.database) {
        const note = await this.database.getNote(noteId);
        if (note) {
          await this.database.upsertNote({
            ...note,
            modified: now,
          });
        }

        // Notify renderer to update note list ordering
        this.notifyModifiedUpdate(noteId, now);
      }
    } finally {
      // Remove from pending set when complete
      this.pendingUpdates.delete(writePromise);
    }
  }

  getDocument(noteId: string): Y.Doc | undefined {
    return this.documents.get(noteId)?.snapshot.getDoc();
  }

  getNoteDoc(noteId: string): NoteDoc | undefined {
    return this.documents.get(noteId)?.noteDoc;
  }

  getVectorClock(
    noteId: string
  ): Record<string, { sequence: number; offset: number; file: string }> | undefined {
    const state = this.documents.get(noteId);
    if (!state) {
      console.log(`[CRDT Manager] getVectorClock: note ${noteId} not loaded`);
      return undefined;
    }
    return state.snapshot.getVectorClock();
  }

  /**
   * Handle document update by writing to disk
   * Called when the doc emits 'update' event (user-generated changes)
   * Note: The update has already been applied to the doc, so we just record it
   */
  private async handleUpdate(noteId: string, update: Uint8Array): Promise<void> {
    const state = this.documents.get(noteId);

    if (!state) {
      return;
    }

    console.log(`[CRDT Manager] handleUpdate for note ${noteId}, size: ${update.length} bytes`);

    // Determine item type for logging (Phase 4: separate task storage)
    const itemType = state.isTask ? 'task' : 'note';

    // Write update to disk using the appropriate storage method based on item type
    const saveResult = state.isTask
      ? await this.storageManager.writeTaskUpdate(state.sdId, noteId, update)
      : await this.storageManager.writeNoteUpdate(state.sdId, noteId, update);

    // Record that the update was already applied to the doc (via Y.Doc's 'update' event)
    // This updates the vector clock to match the doc's current state
    // CRITICAL: await this to ensure the vector clock update is part of the lock chain
    const instanceId = this.storageManager.getInstanceId();
    await state.snapshot.recordExternalUpdate(
      instanceId,
      saveResult.sequence,
      saveResult.offset,
      saveResult.file
    );

    const now = Date.now();
    state.lastModified = now;
    state.editCount++; // Track edits for adaptive snapshot frequency

    // Record activity for cross-instance sync using the correct SD's activity logger
    const activityLogger = this.activityLoggers.get(state.sdId);
    if (activityLogger) {
      try {
        console.log(
          `[CRDT Manager] Recording activity for ${itemType} ${noteId} in SD ${state.sdId} (sequence: ${saveResult.sequence})`
        );
        // Use the new recordActivity() method with item type (Phase 4: activity log format)
        await activityLogger.recordActivity(itemType, noteId, saveResult.sequence);
      } catch (error) {
        // Don't let activity logging errors break the update
        console.error(`[CRDT Manager] Failed to record activity for ${itemType} ${noteId}:`, error);
      }
    } else {
      console.warn(
        `[CRDT Manager] No activity logger found for SD ${state.sdId} when updating ${itemType} ${noteId}`
      );
      console.warn(`[CRDT Manager] Available loggers:`, Array.from(this.activityLoggers.keys()));
    }

    // Record sync event for the event viewer
    this.recordSyncEvent(
      noteId,
      'outgoing',
      instanceId,
      `Local edit (${update.length} bytes)`,
      saveResult.sequence,
      update.length
    );
  }

  /**
   * Get all loaded document IDs
   */
  getLoadedNotes(): string[] {
    return Array.from(this.documents.keys());
  }

  /**
   * Check if a CRDT log file exists for a given item and instance with expected sequence.
   * Used by ActivitySync to verify the CRDT log has synced before triggering reload.
   *
   * @param itemId Item ID (note ID or task ID)
   * @param sdId Storage directory ID
   * @param instanceId Instance ID to check for
   * @param expectedSequence The sequence number from the activity log
   * @param itemType Item type ('note' or 'task')
   * @returns true if a .crdtlog file exists with at least the expected sequence
   */
  async checkCRDTLogExists(
    itemId: string,
    sdId: string,
    instanceId: string,
    expectedSequence: number,
    itemType: ActivityItemType = 'note'
  ): Promise<boolean> {
    const { LogReader } = await import('@shared/storage');
    const { getShardedPath } = await import('@shared/utils/sharding');
    const { NodeFileSystemAdapter } = await import('../storage/node-fs-adapter');
    const fsAdapter = new NodeFileSystemAdapter();

    // Determine logs path based on item type
    const sdPath = this.storageManager.getSDPath(sdId);
    let logsPath: string;

    if (itemType === 'folder') {
      // Folders are singleton CRDTs per SD at {SD}/folders/logs/
      logsPath = fsAdapter.joinPath(sdPath, 'folders', 'logs');
    } else if (itemType === 'project') {
      // Projects are singleton CRDTs per SD at {SD}/projects/logs/
      logsPath = fsAdapter.joinPath(sdPath, 'projects', 'logs');
    } else {
      // Notes and tasks use sharded storage
      const baseDir = itemType === 'task' ? 'tasks' : 'notes';
      const shardedRelativePath = getShardedPath(baseDir, itemId);
      logsPath = fsAdapter.joinPath(sdPath, shardedRelativePath, 'logs');

      // Check if sharded location exists, otherwise try legacy location
      const shardedExists = await fsAdapter.exists(logsPath);
      if (!shardedExists) {
        const legacyLogsPath = fsAdapter.joinPath(sdPath, baseDir, itemId, 'logs');
        const legacyExists = await fsAdapter.exists(legacyLogsPath);
        if (legacyExists) {
          logsPath = legacyLogsPath;
        }
      }
    }

    try {
      const logFiles = await LogReader.listLogFiles(logsPath, fsAdapter);

      // Find ALL log files for this instance (there can be multiple from log rotation)
      const matchingFiles = logFiles.filter((f) => f.instanceId === instanceId);
      if (matchingFiles.length === 0) {
        console.log(
          `[CRDT Manager] checkCRDTLogExists(${itemId}, ${instanceId}, seq=${expectedSequence}): no log files found`
        );
        return false;
      }

      // Check all log files for this instance, tracking the highest sequence across all
      let highestSeq = 0;
      let hasIncompleteFile = false;

      for (const logFile of matchingFiles) {
        const logPath = fsAdapter.joinPath(logsPath, logFile.filename);
        try {
          // Read all records to find the highest sequence
          for await (const record of LogReader.readRecords(logPath, fsAdapter)) {
            if (record.sequence > highestSeq) {
              highestSeq = record.sequence;
            }
          }
        } catch (readError) {
          // File might be incomplete (partial sync)
          const errorMessage = String(readError);
          if (
            errorMessage.includes('Truncated') ||
            errorMessage.includes('incomplete') ||
            errorMessage.includes('still being written')
          ) {
            console.log(
              `[CRDT Manager] checkCRDTLogExists: log file ${logFile.filename} incomplete/truncated`
            );
            hasIncompleteFile = true;
            // Continue checking other files - they might have the sequence we need
          } else {
            throw readError;
          }
        }
      }

      const hasExpectedSeq = highestSeq >= expectedSequence;
      console.log(
        `[CRDT Manager] checkCRDTLogExists(${itemId}, ${instanceId}, expected=${expectedSequence}): ` +
          `checked ${matchingFiles.length} files, highestSeq=${highestSeq}, ready=${hasExpectedSeq}` +
          (hasIncompleteFile ? ' (some files incomplete)' : '')
      );

      // If any file is incomplete (truncated), return false to trigger retry.
      // Even if we found the expected sequence in complete records, the truncated
      // portion may contain additional content that would be missed by reloadNote().
      // This handles partial cloud sync (iCloud/Dropbox) where files are cut off mid-record.
      if (hasIncompleteFile) {
        return false;
      }

      return hasExpectedSeq;
    } catch (error) {
      // Directory might not exist yet
      console.log(`[CRDT Manager] checkCRDTLogExists error:`, error);
      return false;
    }
  }

  /**
   * Reload a note from disk
   *
   * Re-reads all updates from disk and applies them to the in-memory document.
   * This is used for cross-instance synchronization.
   */
  async reloadNote(noteId: string): Promise<void> {
    console.log(`[CRDT Manager] reloadNote called for ${noteId}`);

    const state = this.documents.get(noteId);
    if (!state) {
      // Note not loaded, nothing to do
      console.log(`[CRDT Manager] Note ${noteId} not in documents, skipping reload`);
      console.log(`[CRDT Manager] Loaded notes: ${Array.from(this.documents.keys()).join(', ')}`);
      return;
    }

    try {
      // Load full state from storage and merge with in-memory doc
      // Cache + vector clock system ensures convergence - cached state + new log records
      const loadResult = await this.storageManager.loadNote(state.sdId, noteId);

      // Replace the entire snapshot atomically (doc + vector clock together)
      // This ensures they stay perfectly in sync
      const encodedState = Y.encodeStateAsUpdate(loadResult.doc);
      state.snapshot.replaceWith(encodedState, loadResult.vectorClock);
      loadResult.doc.destroy();

      // CRITICAL: Recreate the NoteDoc wrapper to point to the new Y.Doc
      // replaceWith() destroys the old Y.Doc and creates a new one, so the
      // old NoteDoc wrapper would be pointing to a destroyed document
      state.noteDoc = new NoteDoc(noteId, state.snapshot.getDoc());

      // CRITICAL: Re-register with comment observer for live sync
      // The old observer was attached to the destroyed NoteDoc
      if (this.commentObserver) {
        // Unregister old observer (if any) and register with new NoteDoc
        this.commentObserver.unregisterNote(noteId);
        this.commentObserver.registerNote(noteId, state.noteDoc);

        // Notify about any existing threads in the reloaded state
        // This is necessary because the observer was registered AFTER the state was applied,
        // so it won't fire for existing threads - only for future changes
        const threads = state.noteDoc.getCommentThreads();
        if (threads.length > 0) {
          const threadIds = threads.map((t) => t.id);
          this.commentObserver.notifyThreadsReloaded(noteId, threadIds);
        }
      }

      // CRITICAL: Re-attach the update event listener to the new Y.Doc
      // The old listener was attached to the destroyed doc
      const newDoc = state.snapshot.getDoc();
      newDoc.on('update', (update: Uint8Array, origin: unknown) => {
        // Skip handling if this update came from reload (to avoid duplicate writes)
        if (origin === 'reload') {
          console.log(`[CRDT Manager] Skipping disk write for reload origin on note ${noteId}`);
          this.broadcastUpdate(noteId, update);
          return;
        }

        // Skip handling if this update came from incremental sync (already on disk)
        if (origin === 'sync') {
          return;
        }

        const updatePromise = this.handleUpdate(noteId, update)
          .catch((error: Error) => {
            console.error(`Failed to handle update for note ${noteId}:`, error);
          })
          .finally(() => {
            this.pendingUpdates.delete(updatePromise);
          });

        this.pendingUpdates.add(updatePromise);
      });

      // Broadcast the new state to renderer windows
      this.broadcastUpdate(noteId, encodedState);

      // Record sync events for each remote instance that had updates
      const myInstanceId = this.storageManager.getInstanceId();
      for (const [instanceId, entry] of Object.entries(loadResult.vectorClock)) {
        if (instanceId !== myInstanceId) {
          this.recordSyncEvent(
            noteId,
            'incoming',
            instanceId,
            `Remote sync (seq ${entry.sequence})`,
            entry.sequence,
            encodedState.length
          );
        }
      }

      state.lastModified = Date.now();

      // CRITICAL: Save DB snapshot after reload to cache this work
      // Without this, every reload processes all CRDT logs from scratch (expensive for large notes)
      // Queue the snapshot save (don't await - let it run in background)
      void (async () => {
        try {
          const { state: snapshotState, vectorClock } = await state.snapshot.getSnapshot();
          await this.storageManager.saveNoteSnapshot(
            state.sdId,
            noteId,
            snapshotState,
            vectorClock
          );
          console.log(
            `[CRDT Manager] Saved post-reload snapshot for ${noteId} (vector clock has ${Object.keys(vectorClock).length} instances)`
          );
        } catch (snapshotError) {
          console.error(
            `[CRDT Manager] Failed to save post-reload snapshot for ${noteId}:`,
            snapshotError
          );
          // Non-fatal - just means next reload will be slower
        }
      })();
    } catch (error) {
      console.error(`Failed to reload note ${noteId}:`, error);
      // Re-throw so ActivitySync can retry with exponential backoff
      throw error;
    }
  }

  /**
   * Sync from other instances by applying incremental CRDT updates.
   * This is more efficient than reloadNote() because it:
   * - Doesn't destroy/recreate the document
   * - Only applies new updates (based on vector clock)
   * - Doesn't re-register observers
   *
   * @param noteId The note ID
   * @param sdId The storage directory ID
   */
  async syncFromOtherInstances(noteId: string, sdId?: string): Promise<void> {
    console.log(`[CRDT Manager] syncFromOtherInstances called for ${noteId}`);

    const state = this.documents.get(noteId);
    if (!state) {
      // Note not loaded, nothing to do
      console.log(`[CRDT Manager] Note ${noteId} not in documents, skipping sync`);
      return;
    }

    const noteSdId = sdId ?? state.sdId;

    try {
      // Get our current state vector (shows what we already have)
      const currentDoc = state.snapshot.getDoc();
      const currentStateVector = Y.encodeStateVector(currentDoc);

      // Load from storage - this uses vector clock to only read new log files
      const loadResult = await this.storageManager.loadNote(noteSdId, noteId);

      // Encode the new state as an update, excluding what we already have
      // This gives us ONLY the incremental changes
      const incrementalUpdate = Y.encodeStateAsUpdate(loadResult.doc, currentStateVector);

      // Clean up the temporary doc from storage
      loadResult.doc.destroy();

      // If there's actual new content (update not empty), apply it
      if (incrementalUpdate.length > 0) {
        console.log(
          `[CRDT Manager] Applying ${incrementalUpdate.length} bytes of incremental updates to ${noteId}`
        );

        // Apply the incremental update to our existing doc
        // Using 'sync' origin to distinguish from local edits
        Y.applyUpdate(currentDoc, incrementalUpdate, 'sync');

        // Broadcast the incremental update to renderer
        this.broadcastUpdate(noteId, incrementalUpdate);
      } else {
        console.log(`[CRDT Manager] No new updates for ${noteId}, vector clock already current`);
      }

      // Update our vector clock to match what's in storage
      // This is important even if there were no updates (in case files were compacted)
      // Use updateVectorClock() to update just the vector clock without touching the doc
      state.snapshot.updateVectorClock(loadResult.vectorClock);

      // Save DB snapshot with updated state and vector clock
      const { state: snapshotState, vectorClock } = await state.snapshot.getSnapshot();
      await this.storageManager.saveNoteSnapshot(noteSdId, noteId, snapshotState, vectorClock);

      console.log(
        `[CRDT Manager] Synced ${noteId} from other instances (vector clock has ${Object.keys(vectorClock).length} instances)`
      );

      // Update last modified time
      state.lastModified = Date.now();

      // Record sync events for each remote instance that had updates
      const myInstanceId = this.storageManager.getInstanceId();
      for (const [instanceId, entry] of Object.entries(loadResult.vectorClock)) {
        if (instanceId !== myInstanceId) {
          this.recordSyncEvent(
            noteId,
            'incoming',
            instanceId,
            `Incremental sync (seq ${entry.sequence})`,
            entry.sequence,
            incrementalUpdate.length
          );
        }
      }
    } catch (error) {
      console.error(`Failed to sync note ${noteId} from other instances:`, error);
      // Re-throw so ActivitySync can retry with exponential backoff
      throw error;
    }
  }

  /**
   * Set the activity logger for a specific SD
   *
   * This is called by the main process after initialization of each SD.
   */
  setActivityLogger(sdId: string, logger: import('@shared/storage').ActivityLogger): void {
    console.log(`[CRDT Manager] Registering activity logger for SD: ${sdId}`);
    this.activityLoggers.set(sdId, logger);
    console.log(`[CRDT Manager] Total activity loggers registered:`, this.activityLoggers.size);
  }

  /**
   * Record activity for a note that was moved to this SD from another SD.
   *
   * This notifies other instances (on other machines) that a new note exists
   * in this SD, so they can discover and import it.
   *
   * @param noteId - The note ID
   * @param targetSdId - The target SD where the note was moved to
   */
  async recordMoveActivity(noteId: string, targetSdId: string): Promise<void> {
    const activityLogger = this.activityLoggers.get(targetSdId);
    if (!activityLogger) {
      console.warn(
        `[CRDT Manager] No activity logger found for SD ${targetSdId} when recording move activity for note ${noteId}`
      );
      return;
    }

    try {
      // Use sequence 1 as a signal that this is a newly moved note
      // Other instances will see this activity and check if they have this note
      console.log(`[CRDT Manager] Recording move activity for note ${noteId} in SD ${targetSdId}`);
      await activityLogger.recordNoteActivity(noteId, 1);
    } catch (error) {
      // Don't let activity logging errors break the move
      console.error(`[CRDT Manager] Failed to record move activity for note ${noteId}:`, error);
    }
  }

  /**
   * Load folder tree for an SD (async - waits for data to load from disk)
   */
  async loadFolderTree(sdId: string): Promise<FolderTreeDoc> {
    const existing = this.folderTrees.get(sdId);
    if (existing) {
      return existing;
    }

    // Create new FolderTreeDoc
    const folderTree = new FolderTreeDoc(sdId);

    // Set up update listener to write changes to disk
    folderTree.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.handleFolderUpdate(sdId, update, origin).catch((error: Error) => {
        console.error(`Failed to handle folder update for ${sdId}:`, error);
      });
    });

    this.folderTrees.set(sdId, folderTree);

    // Load updates from disk and wait for completion before returning
    // This ensures the folder tree is fully populated when returned to the caller
    await this.loadFolderTreeUpdates(sdId, folderTree);

    return folderTree;
  }

  /**
   * Reload folder tree from disk (for cross-instance sync)
   *
   * Unlike loadFolderTree(), this forces a reload even if the folder tree
   * is already loaded in memory. Used by activity sync to merge updates
   * from other instances.
   */
  async reloadFolderTree(sdId: string): Promise<void> {
    // Serialize reloads for this SD - wait for any in-progress reload to complete first
    const existingReload = this.folderReloadQueues.get(sdId);
    if (existingReload) {
      console.log(
        `[CRDT Manager] reloadFolderTree called for ${sdId} - waiting for in-progress reload`
      );
      await existingReload;
      console.log(
        `[CRDT Manager] reloadFolderTree for ${sdId} - previous reload completed, skipping duplicate`
      );
      return;
    }

    console.log(`[CRDT Manager] reloadFolderTree called for ${sdId}`);

    // Create a promise for this reload operation
    const reloadPromise = (async () => {
      try {
        // Ensure folder tree exists in memory
        const folderTree = await this.loadFolderTree(sdId);
        const foldersBeforeReload = folderTree.getAllFolders().length;
        console.log(`[CRDT Manager] Folder tree has ${foldersBeforeReload} folders before reload`);

        // Load latest state from disk
        const loadResult = await this.storageManager.loadFolderTree(sdId);

        // Create a temporary FolderTreeDoc to inspect what's on disk
        const tempDoc = FolderTreeDoc.fromUpdate(sdId, Y.encodeStateAsUpdate(loadResult.doc));
        const foldersOnDisk = tempDoc.getAllFolders().length;
        console.log(`[CRDT Manager] Loaded ${foldersOnDisk} folders from disk`);
        tempDoc.destroy();

        // Merge with existing state using Y.applyUpdate with 'load' origin
        // This will merge any new folders/changes from other instances
        Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
        loadResult.doc.destroy();

        const foldersAfterReload = folderTree.getAllFolders().length;
        console.log(`[CRDT Manager] Folder tree has ${foldersAfterReload} folders after reload`);
        console.log(`[CRDT Manager] Successfully reloaded folder tree for ${sdId}`);
      } catch (error) {
        console.error(`[CRDT Manager] Failed to reload folder tree for ${sdId}:`, error);
        throw error;
      } finally {
        // Remove from queue when done
        this.folderReloadQueues.delete(sdId);
      }
    })();

    // Store the promise
    this.folderReloadQueues.set(sdId, reloadPromise);

    // Wait for completion
    await reloadPromise;
  }

  /**
   * Load folder tree updates from disk
   */
  private async loadFolderTreeUpdates(sdId: string, folderTree: FolderTreeDoc): Promise<void> {
    try {
      // Load from storage (handles snapshots, logs, DB cache automatically)
      const loadResult = await this.storageManager.loadFolderTree(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(folderTree.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();

      // Check if folder tree is empty (new installation) - create demo folders for any SD
      const folders = folderTree.getAllFolders();
      if (folders.length === 0) {
        this.createDemoFolders(folderTree, sdId);
      }
    } catch (error) {
      console.error(`Failed to load folder tree updates for ${sdId}:`, error);
      // On error, create demo folders for this SD
      this.createDemoFolders(folderTree, sdId);
    }
  }

  /**
   * Handle folder tree update by writing to disk
   */
  private async handleFolderUpdate(
    sdId: string,
    update: Uint8Array,
    origin: unknown
  ): Promise<void> {
    // Don't persist updates that originated from loading (would create duplicate files)
    if (origin === 'load') {
      return;
    }

    // Write update to disk
    const sequence = await this.storageManager.writeFolderUpdate(sdId, update);

    // Record activity for cross-instance sync (Phase 4: activity log format)
    // Folders use '0' as itemId since there's only one folder tree per SD
    const activityLogger = this.activityLoggers.get(sdId);
    if (activityLogger) {
      try {
        console.log(
          `[CRDT Manager] Recording activity for folder tree in SD ${sdId} (sequence: ${sequence})`
        );
        await activityLogger.recordActivity('folder', '0', sequence);
      } catch (error) {
        // Don't let activity logging errors break the update
        console.error(
          `[CRDT Manager] Failed to record activity for folder tree in SD ${sdId}:`,
          error
        );
      }
    }
  }

  /**
   * Get loaded folder tree
   */
  getFolderTree(sdId: string): FolderTreeDoc | undefined {
    return this.folderTrees.get(sdId);
  }

  /**
   * Load projects doc for an SD (async - waits for data to load from disk)
   * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
   */
  async loadProjectsDoc(sdId: string): Promise<ProjectsDoc> {
    const existing = this.projectsDocs.get(sdId);
    if (existing) {
      return existing;
    }

    // Create new ProjectsDoc
    const projectsDoc = new ProjectsDoc(sdId);

    // Set up update listener to write changes to disk
    projectsDoc.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.handleProjectsUpdate(sdId, update, origin).catch((error: Error) => {
        console.error(`Failed to handle projects update for ${sdId}:`, error);
      });
    });

    this.projectsDocs.set(sdId, projectsDoc);

    // Load updates from disk and wait for completion before returning
    await this.loadProjectsDocUpdates(sdId, projectsDoc);

    // Run migration for existing SQLite-only projects (Phase 4-bis)
    await this.migrateProjectsToCRDT(sdId, projectsDoc);

    return projectsDoc;
  }

  /**
   * Load projects doc updates from disk
   */
  private async loadProjectsDocUpdates(sdId: string, projectsDoc: ProjectsDoc): Promise<void> {
    try {
      // Load from storage (handles snapshots, logs, DB cache automatically)
      const loadResult = await this.storageManager.loadProjects(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(projectsDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();

      // Sync to SQLite cache
      await this.syncProjectsToDb(sdId);
    } catch (error) {
      console.error(`Failed to load projects doc updates for ${sdId}:`, error);
      // On error, just log it - the doc will be empty
    }
  }

  /**
   * Reload projects from disk (for cross-instance sync)
   * Re-reads all updates from disk and applies them to the in-memory document
   */
  async reloadProjects(sdId: string): Promise<void> {
    console.log(`[CRDT Manager] reloadProjects called for SD ${sdId}`);

    const projectsDoc = this.projectsDocs.get(sdId);
    if (!projectsDoc) {
      console.log(`[CRDT Manager] Projects doc for SD ${sdId} not loaded, skipping reload`);
      return;
    }

    try {
      // Load full state from storage
      const loadResult = await this.storageManager.loadProjects(sdId);

      // Replace the entire Y.Doc atomically
      const encodedState = Y.encodeStateAsUpdate(loadResult.doc);
      Y.applyUpdate(projectsDoc.doc, encodedState, 'reload');
      loadResult.doc.destroy();

      console.log(`[CRDT Manager] Reloaded projects for SD ${sdId}`);

      // Sync to SQLite cache
      await this.syncProjectsToDb(sdId);
    } catch (error) {
      console.error(`[CRDT Manager] Failed to reload projects for SD ${sdId}:`, error);
    }
  }

  /**
   * Handle projects doc update by writing to disk and syncing to DB
   */
  private async handleProjectsUpdate(
    sdId: string,
    update: Uint8Array,
    origin: unknown
  ): Promise<void> {
    // Don't persist updates that originated from loading (would create duplicate files)
    if (origin === 'load') {
      return;
    }

    // Write update to disk
    const sequence = await this.storageManager.writeProjectsUpdate(sdId, update);

    // Record activity for cross-instance sync (Phase 4: activity log format)
    // Projects use '0' as itemId since there's only one projects doc per SD
    const activityLogger = this.activityLoggers.get(sdId);
    if (activityLogger) {
      try {
        console.log(
          `[CRDT Manager] Recording activity for projects in SD ${sdId} (sequence: ${sequence})`
        );
        await activityLogger.recordActivity('project', '0', sequence);
      } catch (error) {
        // Don't let activity logging errors break the update
        console.error(
          `[CRDT Manager] Failed to record activity for projects in SD ${sdId}:`,
          error
        );
      }
    }

    // Sync to SQLite cache
    await this.syncProjectsToDb(sdId);
  }

  /**
   * Sync projects CRDT to SQLite cache
   * Extracts all projects from the CRDT and updates the database
   */
  private async syncProjectsToDb(sdId: string): Promise<void> {
    const projectsDoc = this.projectsDocs.get(sdId);
    if (!projectsDoc || !this.database) {
      return;
    }

    try {
      const projects = projectsDoc.extractAllProjects();
      const projectRepo = this.database.getProjectRepository();
      const boardRepo = this.database.getBoardRepository();

      for (const project of projects) {
        // Upsert project directly via SQL (bypass validation since CRDT is source of truth)
        const db = this.database.getAdapter();
        await db.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             slug_prefix = excluded.slug_prefix,
             default_folder_id = excluded.default_folder_id,
             modified = excluded.modified`,
          [
            project.id,
            project.sdId,
            project.name,
            project.slugPrefix,
            project.defaultFolderId ?? null,
            project.deleted ? 1 : 0,
            project.created,
            project.modified,
          ]
        );

        // Sync states, types, and boards from CRDT
        const states = projectsDoc.extractStates(project.id);
        const types = projectsDoc.extractTypes(project.id);
        const boards = projectsDoc.extractBoards(project.id);

        await projectRepo.syncStatesFromCrdt(project.id, states);
        await projectRepo.syncTypesFromCrdt(project.id, types);
        await boardRepo.syncBoardsFromCrdt(project.id, boards);
      }
    } catch (error) {
      console.error(`Failed to sync projects to DB for ${sdId}:`, error);
    }
  }

  /**
   * Get loaded projects doc
   */
  getProjectsDoc(sdId: string): ProjectsDoc | undefined {
    return this.projectsDocs.get(sdId);
  }

  /**
   * Force sync of projects CRDT to SQLite cache
   * Use this when you need to ensure cache is up-to-date before reading
   */
  async syncProjectsToCache(sdId: string): Promise<void> {
    return this.syncProjectsToDb(sdId);
  }

  /**
   * Migrate existing SQLite-only projects to CRDT system (Phase 4-bis).
   * This runs automatically when a ProjectsDoc is first loaded.
   *
   * Migration logic:
   * - If ProjectsDoc is empty AND SQLite has projects -> migrate them
   * - Otherwise, assume migration already done or no projects exist
   */
  private async migrateProjectsToCRDT(sdId: string, projectsDoc: ProjectsDoc): Promise<void> {
    if (!this.database) {
      return;
    }

    try {
      // Check if CRDT already has projects
      const existingProjects = projectsDoc.extractAllProjects();
      if (existingProjects.length > 0) {
        // CRDT already has projects, no migration needed
        return;
      }

      // Check if SQLite has projects for this SD
      const sqliteProjects = await this.database.getProjectRepository().listProjects(sdId, false);
      if (sqliteProjects.length === 0) {
        // No projects to migrate
        return;
      }

      console.log(
        `[CRDT Manager] Migrating ${sqliteProjects.length} projects to CRDT for SD ${sdId}`
      );

      // Migrate each project to CRDT
      for (const project of sqliteProjects) {
        try {
          // Get project configuration from SQLite
          const states = await this.database.getProjectRepository().getStates(project.id);
          const types = await this.database.getProjectRepository().getTypes(project.id);
          const boards = await this.database.getBoardRepository().getBoards(project.id);

          // Create project in CRDT with all its data (preserving IDs and timestamps)
          projectsDoc.createProjectFromData({
            id: project.id,
            name: project.name,
            slugPrefix: project.slugPrefix,
            sdId: project.sdId,
            defaultFolderId: project.defaultFolderId,
            created: project.created,
            modified: project.modified,
            deleted: project.deleted,
            states,
            types,
            boards,
          });

          console.log(`[CRDT Manager] Migrated project: ${project.name} (${project.id})`);
        } catch (error) {
          console.error(`[CRDT Manager] Failed to migrate project ${project.id}:`, error);
          // Continue with other projects even if one fails
        }
      }

      // CRDT update listener will automatically:
      // - Write the updates to disk
      // - Sync back to SQLite cache
      // No manual sync needed here

      console.log(
        `[CRDT Manager] Migration complete for SD ${sdId}: ${sqliteProjects.length} projects migrated`
      );
    } catch (error) {
      console.error(`[CRDT Manager] Failed to migrate projects for SD ${sdId}:`, error);
      // Don't throw - migration failure shouldn't block app startup
    }
  }

  /**
   * Create demo folders for new SDs
   * Uses dynamically generated IDs to ensure uniqueness across SDs
   */
  private createDemoFolders(folderTree: FolderTreeDoc, sdId: string): void {
    // Generate unique IDs for each folder
    const workId = generateBase32Id();
    const projectsId = generateBase32Id();
    const personalId = generateBase32Id();
    const ideasId = generateBase32Id();
    const recipesId = generateBase32Id();

    const folders: FolderData[] = [
      {
        id: workId,
        name: 'Work',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      },
      {
        id: projectsId,
        name: 'Projects',
        parentId: workId,
        sdId,
        order: 0,
        deleted: false,
      },
      {
        id: personalId,
        name: 'Personal',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      },
      {
        id: ideasId,
        name: 'Ideas',
        parentId: personalId,
        sdId,
        order: 0,
        deleted: false,
      },
      {
        id: recipesId,
        name: 'Recipes',
        parentId: personalId,
        sdId,
        order: 1,
        deleted: false,
      },
    ];

    for (const folder of folders) {
      folderTree.createFolder(folder);
    }
  }

  /**
   * Check if an ID is a task (by querying the tasks table)
   * @param id Item ID (could be note or task)
   * @returns true if the ID is a task, false otherwise
   */
  private async isTask(id: string): Promise<boolean> {
    if (!this.database) {
      return false;
    }

    try {
      const taskRepo = this.database.getTaskRepository();
      const task = await taskRepo.getTask(id);
      return task !== null;
    } catch (error) {
      console.error(`[CRDT Manager] Failed to query database for task ${id}:`, error);
      return false;
    }
  }

  /**
   * Get the SD ID for a note by querying the database
   * @param noteId Note ID
   * @returns SD ID or active/primary SD as fallback
   * @throws Error if no SD is available
   */
  private async getNoteSdId(noteId: string): Promise<string> {
    // Try to get from loaded document first (optimization)
    const state = this.documents.get(noteId);
    if (state?.sdId) {
      return state.sdId;
    }

    // Query database for the note's SD ID
    if (this.database) {
      try {
        const note = await this.database.getNote(noteId);
        if (note?.sdId) {
          return note.sdId;
        }
      } catch (error) {
        console.error(`[CRDT Manager] Failed to query database for note ${noteId}:`, error);
      }

      // Fallback to active/primary SD
      try {
        const activeSD = await this.database.getActiveStorageDir();
        if (activeSD) {
          console.log(
            `[CRDT Manager] No sdId found for note ${noteId}, using active SD: ${activeSD.id}`
          );
          return activeSD.id;
        }
        const allSDs = await this.database.getAllStorageDirs();
        if (allSDs.length > 0 && allSDs[0]) {
          console.log(
            `[CRDT Manager] No sdId found for note ${noteId}, using first SD: ${allSDs[0].id}`
          );
          return allSDs[0].id;
        }
      } catch (error) {
        console.error(`[CRDT Manager] Failed to query SDs for fallback:`, error);
      }
    }

    throw new Error(`Cannot determine SD for note ${noteId}: no database or no SDs available`);
  }

  /**
   * Load a note from storage with exponential backoff retry for transient errors
   *
   * Handles truncation errors that can occur during cloud file sync (iCloud, Dropbox, etc.)
   * Retries up to 8 times with exponential backoff before falling back to empty snapshot.
   *
   * NOTE: This method also handles tasks (they use the same CRDT structure as notes).
   * Tasks are stored in separate paths ({SD}/tasks/ instead of {SD}/notes/).
   */
  private async loadNoteWithRetry(
    sdId: string,
    noteId: string,
    isTask: boolean
  ): Promise<DocumentSnapshot> {
    // Retry delays: 100ms, 200ms, 500ms, 1s, 2s, 3s, 5s (total ~12s max wait)
    const delays = [100, 200, 500, 1000, 2000, 3000, 5000];

    // Use the passed isTask parameter (caller may have determined this from activity log metadata
    // or database query - we trust the caller's determination to avoid redundant queries)
    const itemIsTask = isTask;
    const itemType = itemIsTask ? 'task' : 'note';

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        // Route to appropriate storage based on item type
        const loadResult = itemIsTask
          ? await this.storageManager.loadTask(sdId, noteId)
          : await this.storageManager.loadNote(sdId, noteId);

        console.log(
          `[CRDT Manager] Loaded ${itemType} ${noteId} from storage, vectorClock:`,
          JSON.stringify(loadResult.vectorClock)
        );

        // Create snapshot from loaded state
        // CRITICAL: Pass noteId as GUID to ensure consistent client IDs between main and renderer
        const snapshot = DocumentSnapshot.fromStorage(
          Y.encodeStateAsUpdate(loadResult.doc),
          loadResult.vectorClock,
          noteId
        );
        loadResult.doc.destroy(); // Clean up the temporary doc
        return snapshot;
      } catch (error) {
        const errorObj = error as Error;
        const errorMessage = errorObj.message || '';

        // Check if this is a transient error that should be retried
        const isTransient =
          errorMessage.includes('Truncated record') ||
          errorMessage.includes('Truncated header') ||
          errorMessage.includes('incomplete') ||
          errorMessage.includes('still being written') ||
          errorMessage.includes('ENOENT');

        if (isTransient && attempt < delays.length) {
          const delay = delays[attempt] ?? 100;
          console.log(
            `[CRDT Manager] Transient error loading ${itemType} ${noteId} (attempt ${attempt + 1}/${delays.length + 1}), retrying in ${delay}ms: ${errorMessage}`
          );
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }

        // Non-transient error or exhausted retries
        console.error(`Failed to load ${itemType} ${noteId}:`, error);
        break;
      }
    }

    // All retries failed, return empty snapshot
    // CRITICAL: Pass noteId as GUID to ensure consistent client IDs
    return DocumentSnapshot.createEmpty(noteId);
  }

  /**
   * Start periodic snapshot checker
   * Checks all loaded notes every 10 minutes and creates snapshots if needed
   */
  private startPeriodicSnapshotChecker(): void {
    // Check every 10 minutes
    const intervalMs = 10 * 60 * 1000;

    this.snapshotCheckTimer = setInterval(() => {
      this.checkAllLoadedNotesForSnapshots();
    }, intervalMs);

    console.log('[CRDT Manager] Started periodic snapshot checker (every 10 minutes)');
  }

  /**
   * Check all loaded notes and create snapshots if needed
   */
  private checkAllLoadedNotesForSnapshots(): void {
    const noteIds = Array.from(this.documents.keys());

    if (noteIds.length === 0) {
      return;
    }

    console.log(`[CRDT Manager] Periodic snapshot check for ${noteIds.length} loaded notes`);

    for (const noteId of noteIds) {
      this.checkAndCreateSnapshot(noteId);
    }
  }

  /**
   * Calculate adaptive snapshot threshold based on edit rate
   * High activity documents get more frequent snapshots
   */
  private calculateSnapshotThreshold(state: DocumentState): number {
    const now = Date.now();
    const timeSinceLastCheck = now - state.lastSnapshotCheck;
    const timeSinceLastSnapshot = now - state.lastSnapshotCreated;

    // Calculate edits per minute
    const minutesSinceCheck = timeSinceLastCheck / (60 * 1000);
    const editsPerMinute = minutesSinceCheck > 0 ? state.editCount / minutesSinceCheck : 0;

    // Adaptive thresholds based on edit rate:
    // - Very high activity (>10 edits/min): snapshot every 10 updates
    // - High activity (5-10 edits/min): snapshot every 20 updates
    // - Medium activity (1-5 edits/min): snapshot every 50 updates
    // - Low activity (<1 edit/min): snapshot every 10 updates (TEMPORARY: for debugging)
    // - Also snapshot if >30 minutes since last snapshot (catch idle documents)

    if (editsPerMinute > 10) {
      return 10; // Very active
    } else if (editsPerMinute > 5) {
      return 20; // High activity
    } else if (editsPerMinute > 1) {
      return 50; // Medium activity
    } else if (timeSinceLastSnapshot > 30 * 60 * 1000) {
      return 10; // Force snapshot for idle documents (>30 min)
    } else {
      return 10; // Low activity - TEMPORARY: reduced from 500 for debugging
    }
  }

  /**
   * Check if a note needs a snapshot and create one if needed
   * Saves to DB for fast loading on next startup
   * @param noteId Note ID
   */
  private checkAndCreateSnapshot(noteId: string): void {
    console.log(`[CRDT Manager] checkAndCreateSnapshot called for ${noteId}`);
    const state = this.documents.get(noteId);
    if (!state) {
      console.log(`[CRDT Manager] No state found for ${noteId}`);
      return;
    }

    try {
      // Calculate adaptive threshold based on edit rate
      const threshold = this.calculateSnapshotThreshold(state);

      console.log(
        `[CRDT Manager] Snapshot check: editCount=${state.editCount}, threshold=${threshold}, snapshotInProgress=${state.snapshotInProgress}`
      );

      // Check if a snapshot is already in progress - prevents concurrent snapshots
      if (state.snapshotInProgress) {
        console.log(`[CRDT Manager] Snapshot already in progress for ${noteId}, skipping`);
        return;
      }

      // Check if we've exceeded the edit threshold since last snapshot
      if (state.editCount < threshold) {
        console.log(`[CRDT Manager] Below threshold, skipping snapshot`);
        state.lastSnapshotCheck = Date.now();
        return;
      }

      console.log(
        `[CRDT Manager] Creating DB snapshot for note ${noteId}, editCount=${state.editCount}, threshold=${threshold}`
      );

      // Mark snapshot as in progress to prevent concurrent snapshots
      state.snapshotInProgress = true;

      // CRITICAL: Queue the snapshot operation AFTER whatever is currently in the queue
      // This ensures it waits for ALL pending updates, not just the one that just completed
      const previousOp = this.applyUpdateQueues.get(noteId) ?? Promise.resolve();
      console.log(
        `[CRDT Manager] Snapshot queuing: has pending operations = ${!!this.applyUpdateQueues.get(noteId)}`
      );

      const snapshotOp = previousOp
        .then(async () => {
          // Recheck threshold inside the queued operation to prevent duplicate snapshots
          // If another snapshot already ran and reset editCount, we skip this one
          const currentThreshold = this.calculateSnapshotThreshold(state);
          if (state.editCount < currentThreshold) {
            console.log(
              `[CRDT Manager] Skipping snapshot for ${noteId} - editCount (${state.editCount}) below threshold (${currentThreshold}), another snapshot must have run`
            );
            return;
          }

          console.log(`[CRDT Manager] Starting snapshot capture for ${noteId}`);
          const snapshotStartTime = Date.now();

          // Get snapshot data (doc state and vector clock)
          // CRITICAL: await this to ensure doc and vector clock are captured atomically
          const { state: encodedState, vectorClock } = await state.snapshot.getSnapshot();

          console.log(`[CRDT Manager] Saving snapshot for ${noteId}, vector clock:`, vectorClock);

          // Save snapshot to DB using the encoded state we got atomically from getSnapshot()
          // This ensures the encoded state and vector clock are perfectly paired
          await this.storageManager.saveNoteSnapshot(state.sdId, noteId, encodedState, vectorClock);

          // Record snapshot creation metrics
          const now = Date.now();
          const snapshotDuration = now - snapshotStartTime;
          getCRDTMetrics().recordSnapshotCreation(snapshotDuration, {
            note_id: noteId,
            sd_id: state.sdId,
            edit_count: state.editCount,
            threshold,
          });

          console.log(
            `[CRDT Manager] DB snapshot saved (threshold: ${threshold}, edits: ${state.editCount})`
          );

          // Reset edit tracking
          state.editCount = 0;
          state.lastSnapshotCreated = now;
          state.lastSnapshotCheck = now;

          console.log(`[CRDT Manager] Snapshot completed successfully for ${noteId}`);
        })
        .catch((error) => {
          console.error(`[CRDT Manager] Failed to create snapshot for note ${noteId}:`, error);
        })
        .finally(() => {
          // Clear the in-progress flag so new snapshots can be created
          state.snapshotInProgress = false;
          console.log(`[CRDT Manager] Cleared snapshotInProgress flag for ${noteId}`);

          // Clean up queue entry if this was the last operation
          if (this.applyUpdateQueues.get(noteId) === snapshotOp) {
            this.applyUpdateQueues.delete(noteId);
          }
        });

      // Update the operation queue so subsequent operations wait for this snapshot to complete
      this.applyUpdateQueues.set(noteId, snapshotOp);
    } catch (error) {
      console.error(`[CRDT Manager] Failed to create snapshot for note ${noteId}:`, error);
    }
  }

  /**
   * Flush all pending updates to disk and wait for all operation queues
   * Should be called before destroy() during graceful shutdown
   */
  async flush(): Promise<void> {
    const pendingCount = this.pendingUpdates.size;
    const queueCount = this.applyUpdateQueues.size;

    if (pendingCount === 0 && queueCount === 0) {
      console.log('[CRDT Manager] No pending updates or operations to flush');
      return;
    }

    console.log(
      `[CRDT Manager] Flushing ${pendingCount} pending updates and ${queueCount} operation queues...`
    );
    const startTime = Date.now();

    // Wait for all pending update writes to complete
    const updatePromises = Array.from(this.pendingUpdates);

    // Wait for all operation queues (including snapshot operations) to complete
    const queuePromises = Array.from(this.applyUpdateQueues.values());

    await Promise.all([...updatePromises, ...queuePromises]);

    const duration = Date.now() - startTime;
    console.log(`[CRDT Manager] Flushed all pending updates and operations in ${duration}ms`);
  }

  /**
   * Get count of notes that have unsaved edits needing snapshots
   */
  getPendingSnapshotCount(): number {
    let count = 0;
    for (const state of this.documents.values()) {
      if (state.editCount > 0) {
        count++;
      }
    }
    return count;
  }

  /**
   * Create snapshots for all loaded documents with unsaved edits
   * Called during graceful shutdown to ensure all edits are persisted
   */
  async flushSnapshots(onProgress?: (current: number, total: number) => void): Promise<void> {
    // Collect notes that need snapshots (any edits since last snapshot)
    const notesNeedingSnapshots: string[] = [];
    for (const [noteId, state] of this.documents.entries()) {
      if (state.editCount > 0) {
        notesNeedingSnapshots.push(noteId);
      }
    }

    const total = notesNeedingSnapshots.length;
    if (total === 0) {
      console.log('[CRDT Manager] No notes need snapshots');
      return;
    }

    console.log(`[CRDT Manager] Creating shutdown snapshots for ${total} notes...`);

    for (let i = 0; i < notesNeedingSnapshots.length; i++) {
      const noteId = notesNeedingSnapshots[i];
      if (!noteId) continue;
      const state = this.documents.get(noteId);

      if (state) {
        try {
          // Report progress
          if (onProgress) {
            onProgress(i + 1, total);
          }

          console.log(
            `[CRDT Manager] Creating shutdown snapshot for note ${noteId} (${i + 1}/${total})`
          );

          // CRITICAL: Wait for any in-progress operations before taking snapshot
          // This ensures we don't capture state while updates are being applied
          const pendingOp = this.applyUpdateQueues.get(noteId);
          if (pendingOp) {
            console.log(`[CRDT Manager] Waiting for pending operations for note ${noteId}...`);
            await pendingOp;
            console.log(`[CRDT Manager] Pending operations completed for note ${noteId}`);
          } else {
            console.log(`[CRDT Manager] No pending operations for note ${noteId}`);
          }

          // Recheck editCount after waiting for pending operations
          // If another snapshot already ran and reset it, skip this one
          if (state.editCount === 0) {
            console.log(
              `[CRDT Manager] Skipping shutdown snapshot for ${noteId} - editCount is 0, another snapshot must have run`
            );
            continue;
          }

          console.log(
            `[CRDT Manager] Taking shutdown snapshot for ${noteId}, editCount=${state.editCount}`
          );

          // Get snapshot data atomically (await ensures vector clock and state are paired)
          const { state: encodedState, vectorClock } = await state.snapshot.getSnapshot();

          console.log(`[CRDT Manager] Shutdown snapshot captured, vector clock:`, vectorClock);

          await this.storageManager.saveNoteSnapshot(state.sdId, noteId, encodedState, vectorClock);
          state.editCount = 0;
        } catch (error) {
          console.error(`[CRDT Manager] Failed to create shutdown snapshot for ${noteId}:`, error);
          // Continue with other notes
        }
      }
    }

    console.log(`[CRDT Manager] Completed shutdown snapshots for ${total} notes`);
  }

  /**
   * Clean up all documents
   */
  destroy(): void {
    // Stop periodic snapshot checker
    if (this.snapshotCheckTimer) {
      clearInterval(this.snapshotCheckTimer);
      this.snapshotCheckTimer = undefined;
      console.log('[CRDT Manager] Stopped periodic snapshot checker');
    }

    for (const state of this.documents.values()) {
      state.snapshot.destroy();
    }
    this.documents.clear();

    for (const folderTree of this.folderTrees.values()) {
      folderTree.destroy();
    }
    this.folderTrees.clear();

    for (const projectsDoc of this.projectsDocs.values()) {
      projectsDoc.destroy();
    }
    this.projectsDocs.clear();
  }
}
