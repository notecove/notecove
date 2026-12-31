/**
 * CRDT Manager Implementation
 *
 * Manages in-memory Yjs documents for notes.
 * All renderer windows connect to the same in-memory document via IPC.
 */

import * as Y from 'yjs';
import type {
  CRDTManager,
  DocumentState,
  ChannelDocState,
  SnapshotTrackingState,
  SyncEvent,
} from './types';
import { NoteDoc, FolderTreeDoc, ProjectsDoc, ChannelDoc, type UpdateOrigin } from '@shared/crdt';
import type { SmartFolderDoc } from '@notecove/shared';
import { DocumentSnapshot } from '@shared/storage';
import type { AppendLogManager } from '@shared/storage';
import type { VectorClock } from '@shared/storage/note-storage-manager';
import type { ActivityItemType } from '@shared/storage';
import { CRDTCommentObserver } from './crdt-comment-observer';
import { generateBase32Id } from '@shared/utils';
import type { SqliteDatabase } from '../database/database';
import { FolderTreeManager } from './folder-operations';
import { ProjectsManager } from './project-operations';
import type { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';
import { SmartFolderManager } from './smart-folder-manager';
import { ReferenceManager } from './reference-manager';
import { SnapshotManager } from './snapshot-manager';
import { appendFileSync } from 'fs';
import { VIRTUAL_FOLDERS_DIR_NAME } from '@shared/storage/sd-structure';
// Not a top-level value import: see cli-server.ts's import-comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load. `dialog`
// is required lazily below, after the isHeadlessDaemon() check that skips it entirely.
import { mainLogger } from '../logger';
import { CRDT_DEBUG_LOG } from '../debug-log-paths';
import { isHeadlessDaemon } from '../headless';

// Debug logging to file for E2E testing
function debugLog(message: string): void {
  if (process.env['NODE_ENV'] === 'test') {
    try {
      appendFileSync(CRDT_DEBUG_LOG, `${new Date().toISOString()} ${message}\n`);
    } catch {
      // Ignore errors
    }
  }
}

/**
 * Builds the integrity-violation handler CRDTManagerImpl wires into its delegated
 * managers. Normally pops a native dialog to alert the user; under the headless daemon
 * (ELECTRON_RUN_AS_NODE=1) there's no window to pop it over and `electron`'s `dialog`
 * export is unavailable in that mode, so the dialog is skipped and logged instead —
 * via console.error (not mainLogger), since journalctl/launchd log inspection is what
 * actually has to work with this, and there's no structured logger wired up yet.
 */
export function createIntegrityViolationHandler(): (sdId: string, details: string) => void {
  return (sdId: string, details: string) => {
    mainLogger.error(`[CRDT-INTEGRITY] Violation in SD ${sdId}: ${details}`);
    if (isHeadlessDaemon()) {
      console.error(`[Headless] integrity violation dialog suppressed for SD ${sdId}: ${details}`);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
    const { dialog } = require('electron') as typeof import('electron');
    dialog
      .showMessageBox({
        type: 'warning',
        title: 'Data Integrity Notice',
        message: 'A data integrity issue was detected.',
        detail:
          'NoteCove detected an inconsistency in your data. Your data on disk is safe — ' +
          'the problematic write was blocked. You can continue using the app normally.\n\n' +
          'If this happens repeatedly, please contact support.\n\n' +
          `Technical details: ${details}`,
        buttons: ['OK'],
      })
      .catch(() => {
        // Dialog may fail if no window is available — that's OK, the mainLogger.error is sufficient
      });
  };
}

export class CRDTManagerImpl implements CRDTManager {
  private documents = new Map<string, DocumentState>();
  private activityLoggers = new Map<string, import('@shared/storage').ActivityLogger>();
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
  // Operation queues for serializing applyUpdate() AND handleUpdate() calls per note.
  // Both mutate the same DocumentSnapshot (Y.Doc + vector clock) for a note, so they
  // share one queue rather than each having their own: applyUpdate()'s underlying
  // DocumentSnapshot.applyUpdate() is a synchronous sequence-checked write that does
  // NOT participate in DocumentSnapshot's internal operationLock (only
  // recordExternalUpdate(), used by handleUpdate(), does) — without this shared
  // per-note queue, a concurrent IPC edit and a renderer-originated edit on the same
  // note could race on the vector clock and throw spurious sequence violations (gh#92
  // review).
  private applyUpdateQueues = new Map<string, Promise<void>>();
  // Operation queues for serializing loadNote() calls per note
  // Prevents concurrent loads of the same note
  private loadNoteQueues = new Map<string, Promise<Y.Doc>>();
  // Coalesces concurrent reloadNote() calls for the same note into one in-flight
  // reload (gh#92 review) — otherwise two callers (e.g. overlapping CLI edit
  // requests both finding the live doc stale) would race their own independent
  // loadNote() + replaceWith() against the same mutable snapshot.
  private reloadNoteQueues = new Map<string, Promise<void>>();

  // In-memory chat channel docs, ref-counted the same way as notes/tasks (one
  // shared doc per channel, released only once every consumer has unloaded it).
  private channelDocs = new Map<string, ChannelDocState>();
  // Operation queue for serializing loadChannel() calls per channel, same purpose
  // as loadNoteQueues above: prevents concurrent loads of the same channel.
  private loadChannelQueues = new Map<string, Promise<Y.Doc>>();
  // Pending delayed-destroy timers from unloadChannel's grace period (gh#131
  // code review Finding - Performance), keyed by channelId. A loadChannel()
  // for the same channel within the window cancels the timer here and
  // reuses the still-resident doc instead of replaying it from disk.
  private channelUnloadTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Adaptive-snapshot edit-rate tracking that survives across full
  // unload/reload cycles. Unlike notes (kept loaded for an entire editor
  // session via note:open/note:unload), every chat-channel IPC handler does
  // its own self-contained loadChannel() -> mutate -> unloadChannel() call,
  // destroying the channelDocs entry every time. Without a tracking record
  // that outlives that entry, editCount/lastSnapshotCheck/lastSnapshotCreated
  // would reset to zero on every single operation and could never cross the
  // snapshot threshold no matter how many messages were posted.
  private channelSnapshotTracking = new Map<string, SnapshotTrackingState>();

  // Repository for peer-received CRDT updates (injected after construction)
  private peerPendingUpdatesRepo?: PeerPendingUpdatesRepository;

  // Delegated managers for folder trees, projects, smart folders, references, and snapshots
  private folderTreeManager: FolderTreeManager;
  private projectsManager: ProjectsManager;
  private smartFolderManager: SmartFolderManager;
  private referenceManager: ReferenceManager;
  private snapshotManager: SnapshotManager;

  constructor(
    private storageManager: AppendLogManager,
    private database?: SqliteDatabase,
    // Keep-warm window after a chat channel's refCount hits 0 before the
    // doc is actually destroyed (gh#131 code review Finding - Performance).
    // Every chat-channel IPC handler does its own self-contained
    // loadChannel() -> mutate -> unloadChannel() cycle, so without this a
    // burst of back-to-back edits to the same channel would each replay the
    // on-disk log tail since the last snapshot from scratch.
    private channelUnloadGraceMs: number = 2000
  ) {
    // Integrity violation handler — shows a native dialog to alert the user (no-ops under
    // the headless daemon; see createIntegrityViolationHandler above)
    const onIntegrityViolation = createIntegrityViolationHandler();

    // Create delegated managers
    this.folderTreeManager = new FolderTreeManager(
      storageManager,
      (sdId) => this.activityLoggers.get(sdId),
      onIntegrityViolation
    );
    this.projectsManager = new ProjectsManager(
      storageManager,
      database,
      (sdId) => this.activityLoggers.get(sdId),
      onIntegrityViolation
    );
    this.smartFolderManager = new SmartFolderManager(
      storageManager,
      database,
      (sdId) => this.activityLoggers.get(sdId),
      onIntegrityViolation
    );
    this.referenceManager = new ReferenceManager(storageManager, database, (sdId) =>
      this.activityLoggers.get(sdId)
    );
    this.snapshotManager = new SnapshotManager(
      this.documents,
      this.applyUpdateQueues,
      storageManager,
      this.channelDocs
    );

    // Start periodic snapshot checker (every 10 minutes)
    this.snapshotManager.startPeriodicSnapshotChecker();
    // Note: GC is deferred per STORAGE-FORMAT-DESIGN.md
  }

  /**
   * Set the broadcast callback for sending updates to renderer windows
   */
  setBroadcastCallback(callback: (noteId: string, update: Uint8Array) => void): void {
    this.broadcastCallback = callback;
  }

  setPeerPendingUpdatesRepository(repo: PeerPendingUpdatesRepository): void {
    this.peerPendingUpdatesRepo = repo;
    this.folderTreeManager.setPeerPendingUpdatesRepository(repo);
    this.projectsManager.setPeerPendingUpdatesRepository(repo);
  }

  applyPeerUpdateIfLoaded(itemId: string, update: Uint8Array): Promise<void> {
    const state = this.documents.get(itemId);
    if (!state) return Promise.resolve();
    Y.applyUpdate(state.snapshot.getDoc(), update, 'peer');
    return Promise.resolve();
  }

  async runStartupSweep(): Promise<void> {
    if (!this.peerPendingUpdatesRepo) return;

    const groups = await this.peerPendingUpdatesRepo.getAllPendingGroups();
    if (groups.length === 0) return;

    // Group by (itemId, itemType) so we load each CRDT doc at most once
    const byItem = new Map<string, typeof groups>();
    for (const group of groups) {
      const key = `${group.itemType}:${group.itemId}`;
      const existing = byItem.get(key) ?? [];
      existing.push(group);
      byItem.set(key, existing);
    }

    for (const itemGroups of byItem.values()) {
      const { itemId, itemType } = itemGroups[0]!;
      let vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {};

      try {
        if (itemType === 'note' || itemType === 'task') {
          let sdId: string | undefined;
          if (itemType === 'note') {
            const note = await this.database?.getNote(itemId);
            sdId = note?.sdId;
          } else {
            const task = await this.database?.getTaskRepository().getTask(itemId);
            sdId = task?.sdId;
          }
          if (!sdId) continue;

          const loadResult =
            itemType === 'note'
              ? await this.storageManager.loadNote(sdId, itemId)
              : await this.storageManager.loadTask(sdId, itemId);
          vectorClock = loadResult.vectorClock;
          loadResult.doc.destroy();
        } else if (itemType === 'folder') {
          // itemId is the sdId for singleton folder tree docs
          const loadResult = await this.storageManager.loadFolderTree(itemId);
          vectorClock = loadResult.vectorClock;
          loadResult.doc.destroy();
        } else if (itemType === 'project') {
          // itemId is the sdId for singleton projects docs
          const loadResult = await this.storageManager.loadProjects(itemId);
          vectorClock = loadResult.vectorClock;
          loadResult.doc.destroy();
        }
      } catch (err) {
        mainLogger.warn(`[CRDT Manager] runStartupSweep: failed to load ${itemType}/${itemId}`, {
          error: String(err),
        });
        continue;
      }

      for (const group of itemGroups) {
        const entry = vectorClock[group.senderInstanceId];
        if (!entry) continue;
        await this.peerPendingUpdatesRepo
          .deleteUpToSequence(itemId, itemType, group.senderInstanceId, entry.sequence)
          .catch((err: Error) => {
            mainLogger.warn(
              `[CRDT Manager] runStartupSweep: failed to delete pending rows for ${itemType}/${itemId}/${group.senderInstanceId}`,
              { error: String(err) }
            );
          });
      }
    }
  }

  private async applyPendingPeerUpdates(noteId: string, isTask: boolean): Promise<void> {
    if (!this.peerPendingUpdatesRepo) return;
    const itemType = isTask ? ('task' as const) : ('note' as const);
    const rows = await this.peerPendingUpdatesRepo.getByItem(noteId, itemType);
    if (rows.length === 0) return;
    const state = this.documents.get(noteId);
    if (!state) return;
    for (const row of rows) {
      Y.applyUpdate(state.snapshot.getDoc(), row.updateData, 'peer');
    }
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
    const t0 = performance.now();
    const existing = this.documents.get(noteId);

    if (existing) {
      // Document already loaded, increment ref count
      existing.refCount++;
      mainLogger.debug(
        `[CRDT Manager] Note ${noteId} already loaded (cache hit), refCount now: ${existing.refCount} (${(performance.now() - t0).toFixed(1)}ms)`
      );
      return existing.snapshot.getDoc();
    }

    // Check if there's already a load in progress for this note
    const existingLoad = this.loadNoteQueues.get(noteId);
    if (existingLoad) {
      mainLogger.debug(
        `[CRDT Manager] Note ${noteId} is already being loaded, waiting for in-progress load...`
      );
      const doc = await existingLoad;
      // Increment refCount: the queued load stored the document with refCount=1, but
      // each concurrent waiter is an independent consumer and needs its own ref. Without
      // this increment, StrictMode's unmount-and-remount drops refCount to 0 and unloads
      // the document before the remaining waiters can call getState().
      const entry = this.documents.get(noteId);
      if (entry) {
        entry.refCount++;
        mainLogger.debug(
          `[CRDT Manager] Note ${noteId} queue wait done, refCount now: ${entry.refCount} (${(performance.now() - t0).toFixed(1)}ms)`
        );
      } else {
        mainLogger.debug(
          `[CRDT Manager] Note ${noteId} queue wait done but document was unloaded (${(performance.now() - t0).toFixed(1)}ms)`
        );
      }
      return doc;
    }

    mainLogger.debug(`[CRDT Manager] Cold loading note ${noteId} from storage`);

    // Create a promise for the load operation and store it in the queue
    const loadPromise = (async (): Promise<Y.Doc> => {
      try {
        // If sdId not provided, try to determine it from existing updates
        const noteSdId = sdId ?? (await this.getNoteSdId(noteId));

        // Check if this is a task (Phase 4: separate task storage)
        // If caller provided isTask hint, use it (avoids database query during first-time sync)
        // Otherwise query database to determine item type
        const itemIsTask = isTask ?? (await this.isTask(noteId));

        // Load from storage with retry logic for transient errors
        // (e.g., truncated files during cloud sync)
        const tStorage = performance.now();
        const snapshot = await this.loadNoteWithRetry(noteSdId, noteId, itemIsTask);
        mainLogger.debug(
          `[CRDT Manager] loadNoteWithRetry took ${(performance.now() - tStorage).toFixed(1)}ms (note ${noteId})`
        );
        mainLogger.debug(
          `[CRDT Manager] cold load total so far: ${(performance.now() - t0).toFixed(1)}ms (note ${noteId})`
        );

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
        doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
          // Skip handling if this update came from reload (to avoid duplicate writes)
          // The updates from reload are already on disk, we just need to broadcast them
          if (origin === 'reload') {
            // Broadcast to renderer windows
            this.broadcastUpdate(noteId, update);
            return;
          }

          // Skip handling if this update came from a peer device via MPC.
          // The update is held in peer_pending_updates until iCloud delivers the SD file.
          // Broadcast so renderers reflect the change immediately.
          if (origin === 'peer') {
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
              mainLogger.error(`Failed to handle update for note ${noteId}:`, error);
            })
            .finally(() => {
              // Remove from pending set when complete
              this.pendingUpdates.delete(updatePromise);
            });

          // Track this update for graceful shutdown
          this.pendingUpdates.add(updatePromise);
        });

        // Apply any pending peer updates from DB (Option A: query on load).
        // These were received via MPC before iCloud delivered the canonical SD file.
        await this.applyPendingPeerUpdates(noteId, itemIsTask);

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

  /**
   * Wait for all pending CRDT updates to complete.
   * This is critical before unloading a note to ensure all changes are persisted to disk.
   * @param noteId - The note ID (currently unused, waits for all pending updates globally)
   */
  async waitForPendingUpdates(noteId: string): Promise<void> {
    debugLog(
      `[CRDT Manager] waitForPendingUpdates called for note ${noteId}, current pending: ${this.pendingUpdates.size}`
    );
    mainLogger.debug(
      `[CRDT Manager] waitForPendingUpdates called for note ${noteId}, current pending: ${this.pendingUpdates.size}`
    );
    if (this.pendingUpdates.size > 0) {
      debugLog(
        `[CRDT Manager] Waiting for ${this.pendingUpdates.size} pending update(s) before unloading note ${noteId}`
      );
      mainLogger.debug(
        `[CRDT Manager] Waiting for ${this.pendingUpdates.size} pending update(s) before unloading note ${noteId}`
      );
      // Capture current pending updates as an array to avoid race condition
      // where promises might be removed from the Set while we're waiting
      const pendingArray = Array.from(this.pendingUpdates);
      await Promise.all(pendingArray);
      debugLog(`[CRDT Manager] All pending updates complete for note ${noteId}`);
      mainLogger.debug(`[CRDT Manager] All pending updates complete for note ${noteId}`);
    } else {
      debugLog(`[CRDT Manager] No pending updates for note ${noteId}, proceeding immediately`);
      mainLogger.debug(
        `[CRDT Manager] No pending updates for note ${noteId}, proceeding immediately`
      );
    }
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
        mainLogger.debug(
          `[CRDT Manager] unloadNote ${noteId}: waiting for ${this.pendingUpdates.size} pending update(s)`
        );
        await Promise.all(this.pendingUpdates);
        mainLogger.debug(`[CRDT Manager] unloadNote ${noteId}: pending updates complete`);
      }

      // A concurrent loadNote() may have bumped refCount back up while we were
      // awaiting pending updates above - re-check before destroying the document,
      // otherwise we'd evict it out from under whoever just (re)claimed it.
      if (state.refCount > 0) {
        mainLogger.debug(
          `[CRDT Manager] unloadNote ${noteId}: refCount is ${state.refCount} after waiting, note was reloaded - keeping it loaded`
        );
        return;
      }

      // Check if we should create a snapshot before unloading
      this.snapshotManager.checkAndCreateSnapshot(noteId);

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

    mainLogger.debug(
      `[CRDT Manager] Force unloading note ${noteId} (refCount was ${state.refCount})`
    );

    // Check if we should create a snapshot before unloading
    // Skip snapshot if requested (e.g., when reloading from CRDT logs)
    if (!options?.skipSnapshot) {
      this.snapshotManager.checkAndCreateSnapshot(noteId);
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
    sdId: string,
    isTaskHint?: boolean
  ): Promise<{ doc: Y.Doc; vectorClock: VectorClock; isTask: boolean }> {
    const isTask = isTaskHint ?? (await this.isTask(noteId));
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
      mainLogger.warn(
        `[CRDT Manager] Failed to create filesystem snapshot for ${noteId}: ${String(error)}`
      );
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

    mainLogger.debug(
      `[CRDT Manager] Applying update to note ${noteId}, size: ${update.length} bytes`
    );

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
      void this.snapshotManager.checkAndCreateSnapshot(noteId);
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

    // When skipTimestampUpdate=true this is a TipTap initialization update sent during
    // the renderer loading phase. Check whether it actually changes the document state
    // BEFORE touching disk. If it is a no-op (the doc already contains these structures),
    // skip the write entirely — a read should not mutate storage.
    //
    // Y.js is idempotent, so applying the update to the in-memory doc here is safe:
    // if we fall through to the write path below, state.snapshot.applyUpdate will
    // re-apply it and Y.js will simply deduplicate.
    if (skipTimestampUpdate) {
      // Apply with 'ipc' origin so the doc.on('update') listener skips handleUpdate().
      Y.applyUpdate(doc, update, 'ipc');
      const snapAfter = Y.encodeSnapshot(Y.snapshot(doc));
      const stateChanged =
        snapBefore.length !== snapAfter.length ||
        !snapBefore.every((byte, i) => byte === snapAfter[i]);

      if (!stateChanged) {
        mainLogger.debug(
          `[CRDT Manager] Skipping disk write for no-op initialization update on note ${noteId}`
        );
        return;
      }

      // The initialization update genuinely changed the doc (e.g. a brand-new note
      // whose structural updates are still being established). Fall through to write.
      mainLogger.debug(
        `[CRDT Manager] Initialization update for note ${noteId} changed doc state — writing to disk`
      );
    }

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

        // Apply update to snapshot with strict sequencing.
        // Pass 'ipc' origin so the doc.on('update') listener knows this update
        // came from applyUpdate() and should NOT call handleUpdate() (which would double-write).
        // Y.js deduplicates, so re-applying an update already applied in the pre-check
        // above is harmless — this call's purpose is to record the sequence/offset/file
        // in the vector clock.
        const instanceId = this.storageManager.getInstanceId();
        state.snapshot.applyUpdate(
          update,
          instanceId,
          saveResult.sequence,
          saveResult.offset,
          saveResult.file,
          'ipc' // Origin marker to prevent double writes
        );

        // If we reached here with skipTimestampUpdate=true it means the initialization
        // update genuinely changed the doc state (rare). Don't update the timestamp —
        // this is still a loading-phase update, not a user edit.
        if (skipTimestampUpdate) {
          return false;
        }

        const snapAfter = Y.encodeSnapshot(Y.snapshot(doc));
        const stateChanged =
          snapBefore.length !== snapAfter.length ||
          !snapBefore.every((byte, i) => byte === snapAfter[i]);

        if (!stateChanged) {
          mainLogger.debug(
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

        // Record activity for cross-instance sync. Fire-and-forget (gh#92 review): this
        // retries with backoff and must not sit inside the per-note serialized critical
        // path above, or a slow/retrying write would stall every subsequent queued edit
        // to this note.
        this.recordActivityFireAndForget(state.sdId, itemType, noteId, saveResult.sequence);

        return true; // Signal that this was a real update
      } catch (error) {
        mainLogger.error(
          `Failed to handle update for note ${noteId}:`,
          error instanceof Error ? error : new Error(String(error))
        );
        throw error; // Re-throw to propagate error to caller
      }
    })();

    // Track this update for graceful shutdown
    this.pendingUpdates.add(writePromise);

    try {
      const stateChanged = await writePromise;
      mainLogger.debug(`[CRDT Manager] Update written to disk for note ${noteId}`);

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

  /**
   * Records activity for cross-instance sync without blocking the caller (gh#92 review).
   * recordActivityWithRetry() retries with backoff internally before giving up, which
   * would otherwise sit inside applyUpdate's/handleUpdate's per-note serialized critical
   * path and stall every subsequent queued edit to that note. It never throws (exhausted
   * retries fall through to a durable dropped-entry record instead), so firing it without
   * awaiting is safe; the resulting promise is still tracked in pendingUpdates so graceful
   * shutdown drains it.
   */
  private recordActivityFireAndForget(
    sdId: string,
    itemType: 'note' | 'task',
    noteId: string,
    sequence: number
  ): void {
    const activityLogger = this.activityLoggers.get(sdId);
    if (!activityLogger) {
      mainLogger.warn(
        `[CRDT Manager] No activity logger found for SD ${sdId} when updating ${itemType} ${noteId}`
      );
      mainLogger.warn(
        `[CRDT Manager] Available loggers: ${Array.from(this.activityLoggers.keys()).join(', ')}`
      );
      return;
    }
    mainLogger.debug(
      `[CRDT Manager] Recording activity for ${itemType} ${noteId} in SD ${sdId} (sequence: ${sequence})`
    );
    const activityPromise = activityLogger
      .recordActivityWithRetry(itemType, noteId, sequence)
      .catch((err: unknown) => {
        mainLogger.error(
          `[CRDT Manager] recordActivityWithRetry rejected unexpectedly for ${itemType} ${noteId}:`,
          err instanceof Error ? err : new Error(String(err))
        );
      });
    this.pendingUpdates.add(activityPromise);
    void activityPromise.finally(() => this.pendingUpdates.delete(activityPromise));
  }

  getDocument(noteId: string): Y.Doc | undefined {
    return this.documents.get(noteId)?.snapshot.getDoc();
  }

  getNoteDoc(noteId: string): NoteDoc | undefined {
    return this.documents.get(noteId)?.noteDoc;
  }

  /**
   * Load a chat channel's CRDT document into memory (or return the cached one,
   * incrementing its ref count). Ref-counted the same way as loadNote/unloadNote:
   * a leaked ref pins the doc and hides state from later loads (see
   * ADR/integration/cli-ipc-architecture.md L108), so every loadChannel() must be
   * paired with a later unloadChannel(), ideally from a finally block.
   *
   * No SQLite cache yet (chatChannel's sync-state cache table is a later task) —
   * every cold load replays the log + snapshot files on disk directly. A
   * loadChannel() within the channelUnloadGraceMs window after the last
   * unloadChannel() dropped refCount to 0 is NOT a cold load — it reuses
   * the still-resident doc and cancels the pending delayed destroy (gh#131
   * code review Finding - Performance).
   */
  async loadChannel(channelId: string, sdId: string): Promise<Y.Doc> {
    const existing = this.channelDocs.get(channelId);
    if (existing) {
      existing.refCount++;
      this.cancelChannelUnloadTimer(channelId);
      return existing.doc.doc;
    }

    const existingLoad = this.loadChannelQueues.get(channelId);
    if (existingLoad) {
      const doc = await existingLoad;
      const entry = this.channelDocs.get(channelId);
      if (entry) {
        entry.refCount++;
        this.cancelChannelUnloadTimer(channelId);
      }
      return doc;
    }

    const loadPromise = (async (): Promise<Y.Doc> => {
      try {
        const channelDoc = new ChannelDoc(channelId);

        // Register the update listener before the disk load below so the
        // load's own Y.applyUpdate (tagged origin 'load') is filtered out by
        // handleUpdate rather than written straight back to disk — the
        // loading-phase spurious-update filtering documented in
        // ADR/storage/yjs-sync-architecture.md §7 (L200-214) / §7.3 (L421-444).
        channelDoc.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
          if (origin === 'load' || origin === 'reload') {
            return;
          }

          const updatePromise = this.storageManager
            .writeChannelUpdate(sdId, channelId, update)
            .then(async (result) => {
              const activityLogger = this.activityLoggers.get(sdId);
              if (activityLogger) {
                await activityLogger.recordActivity('chat-channel', channelId, result.sequence);
              }

              // Track edits for adaptive snapshot frequency, same as notes/tasks.
              const entry = this.channelDocs.get(channelId);
              if (entry) {
                entry.editCount++;
              }
              this.snapshotManager.checkAndCreateChannelSnapshot(channelId);
            })
            .catch((error: Error) => {
              mainLogger.error(`Failed to handle update for channel ${channelId}:`, error);
            })
            .finally(() => {
              this.pendingUpdates.delete(updatePromise);
            });
          this.pendingUpdates.add(updatePromise);
        });

        const now = Date.now();
        // Hydrate edit-rate tracking from the persistent map (survives past
        // full unloads) rather than always starting a fresh channel at 0 -
        // see channelSnapshotTracking's doc comment above.
        let tracking = this.channelSnapshotTracking.get(channelId);
        if (!tracking) {
          tracking = { editCount: 0, lastSnapshotCheck: now, lastSnapshotCreated: now };
          this.channelSnapshotTracking.set(channelId, tracking);
        }
        this.channelDocs.set(channelId, {
          doc: channelDoc,
          sdId,
          refCount: 1,
          editCount: tracking.editCount,
          lastSnapshotCheck: tracking.lastSnapshotCheck,
          lastSnapshotCreated: tracking.lastSnapshotCreated,
          snapshotInProgress: false,
        });

        try {
          const loadResult = await this.storageManager.loadChannel(sdId, channelId);
          Y.applyUpdate(channelDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
          loadResult.doc.destroy();
        } catch (error) {
          // Channel may not exist on disk yet (new channel not yet persisted)
          mainLogger.debug(
            `[CRDT Manager] No data on disk yet for channel ${channelId} in SD ${sdId}: ${String(error)}`
          );
        }

        return channelDoc.doc;
      } finally {
        this.loadChannelQueues.delete(channelId);
      }
    })();

    this.loadChannelQueues.set(channelId, loadPromise);
    return loadPromise;
  }

  /**
   * Unload a chat channel from memory (decrements ref count; only destroys the
   * doc once no more consumers hold a ref).
   */
  async unloadChannel(channelId: string): Promise<void> {
    const state = this.channelDocs.get(channelId);
    if (!state) {
      return;
    }

    state.refCount--;
    if (state.refCount > 0) {
      return;
    }

    // Wait for pending updates to complete before unloading, same as
    // unloadNote: a leaked refCount pins a doc and hides state from later
    // loads (ADR/integration/cli-ipc-architecture.md L108).
    if (this.pendingUpdates.size > 0) {
      await Promise.all(this.pendingUpdates);
    }

    // A concurrent loadChannel() may have bumped refCount back up while we
    // were awaiting pending updates above - re-check before destroying.
    if (state.refCount > 0) {
      return;
    }

    // Don't destroy immediately - keep the doc warm for a short grace
    // period (gh#131 code review Finding - Performance) so a following
    // loadChannel() for the same channel (e.g. the next message in a burst)
    // reuses it instead of replaying the on-disk log tail from scratch. A
    // loadChannel() within the window cancels this timer via
    // cancelChannelUnloadTimer().
    this.cancelChannelUnloadTimer(channelId);
    const timer = setTimeout(() => {
      this.channelUnloadTimers.delete(channelId);
      void this.finalizeChannelUnload(channelId);
    }, this.channelUnloadGraceMs);
    this.channelUnloadTimers.set(channelId, timer);
  }

  private cancelChannelUnloadTimer(channelId: string): void {
    const timer = this.channelUnloadTimers.get(channelId);
    if (timer) {
      clearTimeout(timer);
      this.channelUnloadTimers.delete(channelId);
    }
  }

  /**
   * Actually destroy a chat channel's doc once its unload grace period has
   * elapsed with no intervening loadChannel() reusing it.
   */
  private async finalizeChannelUnload(channelId: string): Promise<void> {
    const state = this.channelDocs.get(channelId);
    if (!state || state.refCount > 0) {
      return;
    }

    // Check if we should create a snapshot before unloading, same as unloadNote.
    this.snapshotManager.checkAndCreateChannelSnapshot(channelId);

    // If that just queued (or found already in flight) an async snapshot
    // write, wait for it to settle before reading/destroying below - this
    // both avoids encoding a just-destroyed Y.Doc and ensures the counters
    // persisted into channelSnapshotTracking reflect the post-snapshot reset
    // rather than the stale pre-reset values.
    const pendingSnapshotOp = this.applyUpdateQueues.get(channelId);
    if (pendingSnapshotOp) {
      await pendingSnapshotOp.catch(() => {});
    }

    // A concurrent loadChannel() may have bumped refCount back up while we
    // were awaiting the snapshot op above - re-check before destroying.
    if (state.refCount > 0) {
      return;
    }

    // Persist edit-rate tracking so it survives this unload - see
    // channelSnapshotTracking's doc comment above.
    this.channelSnapshotTracking.set(channelId, {
      editCount: state.editCount,
      lastSnapshotCheck: state.lastSnapshotCheck,
      lastSnapshotCreated: state.lastSnapshotCreated,
    });

    state.doc.destroy();
    this.channelDocs.delete(channelId);
  }

  /**
   * Get a chat channel's ChannelDoc wrapper (if loaded).
   */
  getChannelDoc(channelId: string): ChannelDoc | undefined {
    return this.channelDocs.get(channelId)?.doc;
  }

  /**
   * Reload a chat channel's CRDT document from disk (for cross-instance sync).
   * Called by ActivitySync when a 'chat-channel' activity entry is detected.
   * Merges new state into the existing in-memory doc, mirroring
   * ReferenceManager.reloadReference. After merging, refreshes the channel's
   * SQLite cache (tier 1) with the merged state so the DB cache doesn't drift
   * stale relative to cross-instance activity between cold loads.
   *
   * Unlike reloadReference, if the channel isn't currently loaded this is a
   * no-op: loadChannel/unloadChannel are ref-counted (every load must be
   * paired with an unload), so there's no in-memory doc to refresh here, and
   * the next real loadChannel() call will read the latest state from disk anyway.
   */
  async reloadChannel(channelId: string, sdId: string): Promise<void> {
    const entry = this.channelDocs.get(channelId);
    if (!entry) {
      return;
    }

    try {
      const loadResult = await this.storageManager.loadChannel(sdId, channelId);
      Y.applyUpdate(entry.doc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'reload');
      loadResult.doc.destroy();

      // Refresh the DB cache with the merged state. Fire-and-forget: don't block
      // the caller, failures are non-fatal (the cache just stays as it was).
      const mergedState = Y.encodeStateAsUpdate(entry.doc.doc);
      void this.storageManager
        .saveChannelDbSnapshot(sdId, channelId, mergedState, loadResult.vectorClock)
        .catch((err: unknown) =>
          console.error(
            `[CRDT Manager] Failed to refresh DB cache for channel ${channelId} after reload:`,
            err
          )
        );
    } catch (error) {
      console.error(`[CRDT Manager] Failed to reload channel ${channelId}:`, error);
      throw error;
    }
  }

  /**
   * Mark a note as dirty so flushSnapshots() will persist its current in-memory state.
   * Use this after calling noteDoc.updateMetadata() directly from the main process
   * (i.e., outside the normal IPC edit path that increments editCount automatically).
   */
  markDirty(noteId: string): void {
    const state = this.documents.get(noteId);
    if (state) {
      state.editCount++;
    }
  }

  getVectorClock(
    noteId: string
  ): Record<string, { sequence: number; offset: number; file: string }> | undefined {
    const state = this.documents.get(noteId);
    if (!state) {
      mainLogger.debug(`[CRDT Manager] getVectorClock: note ${noteId} not loaded`);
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
    // Chain onto the SAME per-note queue that applyUpdate() uses — see the comment on
    // applyUpdateQueues's declaration for why handleUpdate() can't have its own
    // independent queue (gh#92 review).
    const previousOp = this.applyUpdateQueues.get(noteId) ?? Promise.resolve();
    const currentOp = previousOp.then(
      () => this.executeHandleUpdate(noteId, update),
      () => this.executeHandleUpdate(noteId, update)
    );
    const sanitizedOp = currentOp.catch(() => {
      // Swallow error for the chain - the actual error is propagated to the caller
    });
    this.applyUpdateQueues.set(noteId, sanitizedOp);
    void sanitizedOp.finally(() => {
      if (this.applyUpdateQueues.get(noteId) === sanitizedOp) {
        this.applyUpdateQueues.delete(noteId);
      }
    });
    return currentOp;
  }

  /**
   * Execute the actual handleUpdate logic.
   * This is separated from handleUpdate() to enable operation queuing (gh#92).
   */
  private async executeHandleUpdate(noteId: string, update: Uint8Array): Promise<void> {
    const state = this.documents.get(noteId);

    if (!state) {
      return;
    }

    mainLogger.debug(
      `[CRDT Manager] handleUpdate for note ${noteId}, size: ${update.length} bytes`
    );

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

    // Record activity for cross-instance sync. Fire-and-forget (gh#92 review): see the
    // comment in executeApplyUpdate/recordActivityFireAndForget for why this must not
    // block the per-note serialized critical path.
    this.recordActivityFireAndForget(state.sdId, itemType, noteId, saveResult.sequence);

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
    const { getSdFileSystem } = await import('../storage/sd-file-system');
    const { decompress: zstdDecompress } = await import('../utils/compression');
    const fsAdapter = getSdFileSystem();

    // Determine logs path based on item type
    const sdPath = this.storageManager.getSDPath(sdId);
    let logsPath: string;

    if (itemType === 'folder') {
      // Folders are singleton CRDTs per SD at {SD}/folders/logs/
      logsPath = fsAdapter.joinPath(sdPath, 'folders', 'logs');
    } else if (itemType === 'project') {
      // Projects are singleton CRDTs per SD at {SD}/projects/logs/
      logsPath = fsAdapter.joinPath(sdPath, 'projects', 'logs');
    } else if (itemType === 'virtual-folder') {
      // Smart folders are singleton CRDTs per SD at {SD}/virtual-folders/logs/
      logsPath = fsAdapter.joinPath(sdPath, VIRTUAL_FOLDERS_DIR_NAME, 'logs');
    } else {
      // Notes, tasks, references, and chat channels use sharded storage
      const baseDir =
        itemType === 'task'
          ? 'tasks'
          : itemType === 'reference'
            ? 'references'
            : itemType === 'chat-channel'
              ? 'channels'
              : 'notes';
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
        mainLogger.debug('[CRDT Manager] checkCRDTLogExists: no log files found', {
          itemId,
          instanceId,
          expectedSequence,
        });
        return false;
      }

      // Check all log files for this instance, tracking the highest sequence across all
      let highestSeq = 0;
      let hasIncompleteFile = false;

      for (const logFile of matchingFiles) {
        const logPath = fsAdapter.joinPath(logsPath, logFile.filename);
        const isCompressed = logFile.filename.endsWith('.crdtlog.zst');
        const readOptions = isCompressed ? { decompress: zstdDecompress } : undefined;
        try {
          // Read all records to find the highest sequence
          for await (const record of LogReader.readRecords(
            logPath,
            fsAdapter,
            undefined,
            readOptions
          )) {
            if (record.sequence > highestSeq) {
              highestSeq = record.sequence;
            }
          }
        } catch (readError) {
          // File might be incomplete (partial sync) or empty/corrupt (e.g. 9-byte zstd-of-empty)
          const errorMessage = String(readError);
          if (
            errorMessage.includes('Truncated') ||
            errorMessage.includes('incomplete') ||
            errorMessage.includes('still being written')
          ) {
            mainLogger.debug('[CRDT Manager] checkCRDTLogExists: log file incomplete/truncated', {
              filename: logFile.filename,
            });
            hasIncompleteFile = true;
            // Continue checking other files - they might have the sequence we need
          } else if (errorMessage.includes('Invalid log file')) {
            // Decompressed but structurally invalid (e.g. 9-byte zstd-of-empty) — skip gracefully
            mainLogger.debug('[CRDT Manager] checkCRDTLogExists: skipping invalid/corrupt file', {
              filename: logFile.filename,
              error: errorMessage,
            });
          } else {
            throw readError;
          }
        }
      }

      const hasExpectedSeq = highestSeq >= expectedSequence;
      mainLogger.debug('[CRDT Manager] checkCRDTLogExists result', {
        itemId,
        instanceId,
        expectedSequence,
        filesChecked: matchingFiles.length,
        highestSeq,
        ready: hasExpectedSeq,
        incomplete: hasIncompleteFile || undefined,
      });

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
      mainLogger.debug('[CRDT Manager] checkCRDTLogExists error', { error: String(error) });
      return false;
    }
  }

  /**
   * Reload a note from disk
   *
   * Re-reads all updates from disk and applies them to the in-memory document.
   * This is used for cross-instance synchronization. Concurrent calls for the
   * same note share a single in-flight reload (see reloadNoteQueues) rather
   * than racing independent loadNote() + replaceWith() sequences.
   */
  async reloadNote(noteId: string): Promise<void> {
    const existingReload = this.reloadNoteQueues.get(noteId);
    if (existingReload) {
      mainLogger.debug(
        `[CRDT Manager] Note ${noteId} is already being reloaded, waiting for in-progress reload...`
      );
      return existingReload;
    }

    const reloadPromise = this.reloadNoteInternal(noteId).finally(() => {
      this.reloadNoteQueues.delete(noteId);
    });
    this.reloadNoteQueues.set(noteId, reloadPromise);
    return reloadPromise;
  }

  private async reloadNoteInternal(noteId: string): Promise<void> {
    mainLogger.debug(`[CRDT Manager] reloadNote called for ${noteId}`);

    const state = this.documents.get(noteId);
    if (!state) {
      // Note not loaded, nothing to do
      mainLogger.debug(`[CRDT Manager] Note ${noteId} not in documents, skipping reload`);
      mainLogger.debug(
        `[CRDT Manager] Loaded notes: ${Array.from(this.documents.keys()).join(', ')}`
      );
      return;
    }

    try {
      // Load full state from storage and merge with in-memory doc
      // Cache + vector clock system ensures convergence - cached state + new log records
      const loadResult = await this.storageManager.loadNote(state.sdId, noteId);

      // loadNote() reconstructs independently from disk (best snapshot + log files) and
      // can legitimately be BEHIND the live in-memory snapshot for some instance — e.g. a
      // local edit recorded via recordExternalUpdate that hasn't been snapshotted to disk
      // yet, or a log file that's genuinely truncated mid-sync (swallowed-and-continue per
      // Storage Tenets, not an error). Adopting loadResult wholesale would silently revert
      // the live doc and regress its vector clock (gh#95 TOCTOU). Instead, merge: Y.applyUpdate
      // is commutative/idempotent, so unioning the live doc's state with the loaded state is
      // lossless regardless of which side is ahead, and taking the per-instance max of the
      // two vector clocks keeps it monotonic.
      const liveEncodedState = Y.encodeStateAsUpdate(state.snapshot.getDoc());
      const loadedEncodedState = Y.encodeStateAsUpdate(loadResult.doc);
      const mergedDoc = new Y.Doc();
      Y.applyUpdate(mergedDoc, liveEncodedState, 'reload');
      Y.applyUpdate(mergedDoc, loadedEncodedState, 'reload');
      const encodedState = Y.encodeStateAsUpdate(mergedDoc);
      mergedDoc.destroy();
      loadResult.doc.destroy();

      const liveVectorClock = state.snapshot.getVectorClock();
      const mergedVectorClock: VectorClock = { ...liveVectorClock };
      for (const [instanceId, entry] of Object.entries(loadResult.vectorClock)) {
        const existing = mergedVectorClock[instanceId];
        if (!existing || entry.sequence > existing.sequence) {
          mergedVectorClock[instanceId] = entry;
        }
      }

      // Replace the entire snapshot atomically (doc + vector clock together)
      // This ensures they stay perfectly in sync
      state.snapshot.replaceWith(encodedState, mergedVectorClock);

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
      newDoc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
        // Skip handling if this update came from reload (to avoid duplicate writes)
        if (origin === 'reload') {
          mainLogger.debug(
            `[CRDT Manager] Skipping disk write for reload origin on note ${noteId}`
          );
          this.broadcastUpdate(noteId, update);
          return;
        }

        // Skip handling if this update came from incremental sync (already on disk)
        if (origin === 'sync') {
          return;
        }

        const updatePromise = this.handleUpdate(noteId, update)
          .catch((error: Error) => {
            mainLogger.error(`Failed to handle update for note ${noteId}:`, error);
          })
          .finally(() => {
            this.pendingUpdates.delete(updatePromise);
          });

        this.pendingUpdates.add(updatePromise);
      });

      // Broadcast the new state to renderer windows
      this.broadcastUpdate(noteId, encodedState);

      // Record sync events for each remote instance that had updates. Use the merged
      // (post-max) sequence, not loadResult's raw value, in case the live snapshot was
      // already ahead for that instance.
      const myInstanceId = this.storageManager.getInstanceId();
      for (const [instanceId, loadedEntry] of Object.entries(loadResult.vectorClock)) {
        if (instanceId !== myInstanceId) {
          // mergedVectorClock always has an entry for every instanceId present in
          // loadResult.vectorClock (see the merge loop above); loadedEntry is a safe fallback.
          const sequence = mergedVectorClock[instanceId]?.sequence ?? loadedEntry.sequence;
          this.recordSyncEvent(
            noteId,
            'incoming',
            instanceId,
            `Remote sync (seq ${sequence})`,
            sequence,
            encodedState.length
          );
        }
      }

      // Clean up peer_pending_updates rows now covered by the delivered SD file
      if (this.peerPendingUpdatesRepo) {
        const itemType = state.isTask ? 'task' : 'note';
        for (const [instanceId, loadedEntry] of Object.entries(loadResult.vectorClock)) {
          if (instanceId !== myInstanceId) {
            const sequence = mergedVectorClock[instanceId]?.sequence ?? loadedEntry.sequence;
            await this.peerPendingUpdatesRepo
              .deleteUpToSequence(noteId, itemType, instanceId, sequence)
              .catch((err: Error) => {
                mainLogger.warn(
                  `[CRDT Manager] Failed to clean peer_pending_updates for ${noteId}/${instanceId}:`,
                  { error: String(err) }
                );
              });
          }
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
          mainLogger.debug(
            `[CRDT Manager] Saved post-reload snapshot for ${noteId} (vector clock has ${Object.keys(vectorClock).length} instances)`
          );
        } catch (snapshotError) {
          mainLogger.error(
            `[CRDT Manager] Failed to save post-reload snapshot for ${noteId}:`,
            snapshotError instanceof Error ? snapshotError : new Error(String(snapshotError))
          );
          // Non-fatal - just means next reload will be slower
        }
      })();
    } catch (error) {
      mainLogger.error(
        `Failed to reload note ${noteId}:`,
        error instanceof Error ? error : new Error(String(error))
      );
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
    mainLogger.debug('[CRDT Manager] syncFromOtherInstances', { noteId: noteId.substring(0, 8) });

    const state = this.documents.get(noteId);
    if (!state) {
      mainLogger.debug('[CRDT Manager] Note not loaded, skipping sync', {
        noteId: noteId.substring(0, 8),
      });
      return;
    }

    const noteSdId = sdId ?? state.sdId;

    try {
      // Get our current state vector (shows what we already have)
      const currentDoc = state.snapshot.getDoc();
      const currentStateVector = Y.encodeStateVector(currentDoc);

      // Log current metadata BEFORE sync
      const noteDoc = state.noteDoc;
      if (noteDoc) {
        const metadataBefore = noteDoc.getMetadata();
        mainLogger.debug('[CRDT Manager] Before sync metadata', {
          noteId: noteId.substring(0, 8),
          stateId: metadataBefore.stateId,
          modified: metadataBefore.modified,
        });
      }

      mainLogger.debug('[CRDT Manager] Loading from storage', {
        noteId: noteId.substring(0, 8),
        sdId: noteSdId.substring(0, 8),
      });
      const loadResult = state.isTask
        ? await this.storageManager.loadTask(noteSdId, noteId)
        : await this.storageManager.loadNote(noteSdId, noteId);
      mainLogger.debug('[CRDT Manager] Loaded, checking for new data', {
        noteId: noteId.substring(0, 8),
      });

      // Encode the new state as an update, excluding what we already have
      // This gives us ONLY the incremental changes
      const incrementalUpdate = Y.encodeStateAsUpdate(loadResult.doc, currentStateVector);

      const loadedMetadata = loadResult.doc.getMap('metadata');
      mainLogger.debug('[CRDT Manager] Loaded doc metadata', {
        stateId: String(loadedMetadata.get('stateId')),
        modified: String(loadedMetadata.get('modified')),
      });

      // Clean up the temporary doc from storage
      loadResult.doc.destroy();

      // If there's actual new content (update not empty), apply it
      if (incrementalUpdate.length > 0) {
        mainLogger.debug(
          `[CRDT Manager] Applying ${incrementalUpdate.length} bytes of incremental updates to ${noteId.substring(0, 8)}...`
        );

        // Apply the incremental update to our existing doc
        // Using 'sync' origin to distinguish from local edits
        Y.applyUpdate(currentDoc, incrementalUpdate, 'sync');

        // Log metadata AFTER applying update
        if (noteDoc) {
          const metadataAfter = noteDoc.getMetadata();
          mainLogger.debug(
            `[CRDT Manager] AFTER sync - ${noteId.substring(0, 8)}... metadata: stateId=${metadataAfter.stateId}, modified=${metadataAfter.modified}`
          );
        }

        // Broadcast the incremental update to renderer
        this.broadcastUpdate(noteId, incrementalUpdate);
      } else {
        mainLogger.debug(
          `[CRDT Manager] No new updates for ${noteId.substring(0, 8)}..., vector clock already current`
        );
        // Log current metadata even when no updates
        if (noteDoc) {
          const metadataCurrent = noteDoc.getMetadata();
          mainLogger.debug(
            `[CRDT Manager] Current metadata (no updates): stateId=${metadataCurrent.stateId}, modified=${metadataCurrent.modified}`
          );
        }
      }

      // Update our vector clock to match what's in storage.
      // IMPORTANT: Preserve the current instance's in-memory entry.
      // handleUpdate / executeApplyUpdate own that entry; letting syncFromOtherInstances
      // overwrite it with the on-disk value creates a race: if handleUpdate already wrote
      // seq=N to the CRDT log but hasn't yet called recordExternalUpdate, this read would
      // set the in-memory clock to seq=N; then recordExternalUpdate(seq=N) would see
      // expectedSequence = N+1 and throw a spurious sequence violation.
      const currentInstanceId = this.storageManager.getInstanceId();
      const currentVc = state.snapshot.getVectorClock();
      const mergedVc: Record<string, { sequence: number; offset: number; file: string }> = {
        ...loadResult.vectorClock,
      };
      const inMemoryEntry = currentVc[currentInstanceId];
      if (inMemoryEntry !== undefined) {
        // Preserve the higher of the two (in-memory wins in a running process)
        mergedVc[currentInstanceId] = inMemoryEntry;
      } else {
        // No in-memory entry yet — remove the disk entry so handleUpdate can set it fresh
        delete mergedVc[currentInstanceId];
      }
      state.snapshot.updateVectorClock(mergedVc);

      // Save DB snapshot with updated state and vector clock
      const { state: snapshotState, vectorClock } = await state.snapshot.getSnapshot();
      await this.storageManager.saveNoteSnapshot(noteSdId, noteId, snapshotState, vectorClock);

      mainLogger.debug(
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

      // Clean up peer_pending_updates rows now covered by the delivered SD file
      if (this.peerPendingUpdatesRepo) {
        const itemType = state.isTask ? 'task' : 'note';
        for (const [instanceId, entry] of Object.entries(loadResult.vectorClock)) {
          if (instanceId !== myInstanceId) {
            await this.peerPendingUpdatesRepo
              .deleteUpToSequence(noteId, itemType, instanceId, entry.sequence)
              .catch((err: Error) => {
                mainLogger.warn(
                  `[CRDT Manager] Failed to clean peer_pending_updates for ${noteId}/${instanceId}:`,
                  { error: String(err) }
                );
              });
          }
        }
      }
    } catch (error) {
      mainLogger.error(
        `Failed to sync note ${noteId} from other instances:`,
        error instanceof Error ? error : new Error(String(error))
      );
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
    mainLogger.debug(`[CRDT Manager] Registering activity logger for SD: ${sdId}`);
    this.activityLoggers.set(sdId, logger);
    mainLogger.debug(
      `[CRDT Manager] Total activity loggers registered: ${this.activityLoggers.size}`
    );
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
      mainLogger.warn(
        `[CRDT Manager] No activity logger found for SD ${targetSdId} when recording move activity for note ${noteId}`
      );
      return;
    }

    try {
      // Use sequence 1 as a signal that this is a newly moved note
      // Other instances will see this activity and check if they have this note
      mainLogger.debug(
        `[CRDT Manager] Recording move activity for note ${noteId} in SD ${targetSdId}`
      );
      await activityLogger.recordNoteActivity(noteId, 1);
    } catch (error) {
      // Don't let activity logging errors break the move
      mainLogger.error(
        `[CRDT Manager] Failed to record move activity for note ${noteId}:`,
        error instanceof Error ? error : new Error(String(error))
      );
    }
  }

  // MARK: - Folder Tree Operations (delegated to FolderTreeManager)

  /**
   * Load folder tree for an SD (async - waits for data to load from disk)
   */
  async loadFolderTree(sdId: string): Promise<FolderTreeDoc> {
    return this.folderTreeManager.loadFolderTree(sdId);
  }

  /**
   * Reload folder tree from disk (for cross-instance sync)
   */
  async reloadFolderTree(sdId: string): Promise<void> {
    return this.folderTreeManager.reloadFolderTree(sdId);
  }

  removeFolderTree(sdId: string): void {
    this.folderTreeManager.removeFolderTree(sdId);
  }

  removeProjectsDoc(sdId: string): void {
    this.projectsManager.removeProjectsDoc(sdId);
  }

  removeSmartFolderDoc(sdId: string): void {
    this.smartFolderManager.removeSmartFolderDoc(sdId);
    this.referenceManager.removeSD(sdId);
  }

  /**
   * Get loaded folder tree
   */
  getFolderTree(sdId: string): FolderTreeDoc | undefined {
    return this.folderTreeManager.getFolderTree(sdId);
  }

  /**
   * Wait for the folder tree's most recently triggered disk write to finish.
   * Folder mutations have no cache-sync choke point to piggyback the flush
   * on (unlike projects/smart folders), so IPC handlers call this directly
   * after mutating the folder tree.
   */
  async flushFolderTreeWrite(sdId: string): Promise<void> {
    return this.folderTreeManager.flushPendingWrite(sdId);
  }

  // MARK: - Project Operations (delegated to ProjectsManager)

  /**
   * Load projects doc for an SD (async - waits for data to load from disk)
   * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
   */
  async loadProjectsDoc(sdId: string): Promise<ProjectsDoc> {
    return this.projectsManager.loadProjectsDoc(sdId);
  }

  /**
   * Reload projects from disk (for cross-instance sync)
   */
  async reloadProjects(sdId: string): Promise<void> {
    return this.projectsManager.reloadProjects(sdId);
  }

  /**
   * Get loaded projects doc
   */
  getProjectsDoc(sdId: string): ProjectsDoc | undefined {
    return this.projectsManager.getProjectsDoc(sdId);
  }

  /**
   * Force sync of projects CRDT to SQLite cache
   */
  async syncProjectsToCache(sdId: string): Promise<void> {
    return this.projectsManager.syncProjectsToCache(sdId);
  }

  /** Flush the incremental update produced since stateVectorBefore to disk. */
  async persistProjectsToDisk(sdId: string, stateVectorBefore: Uint8Array): Promise<void> {
    return this.projectsManager.persistProjectsToDisk(sdId, stateVectorBefore);
  }

  // MARK: - Smart Folder Operations (delegated to SmartFolderManager)

  /**
   * Load smart folder doc for an SD (async - waits for data to load from disk)
   */
  async loadSmartFolderDoc(sdId: string): Promise<SmartFolderDoc> {
    return this.smartFolderManager.loadSmartFolderDoc(sdId);
  }

  /**
   * Reload smart folders from disk (for cross-instance sync)
   */
  async reloadSmartFolders(sdId: string): Promise<void> {
    return this.smartFolderManager.reloadSmartFolderDoc(sdId);
  }

  /**
   * Get loaded smart folder doc
   */
  getSmartFolderDoc(sdId: string): SmartFolderDoc | undefined {
    return this.smartFolderManager.getSmartFolderDoc(sdId);
  }

  /**
   * Force sync of smart folders CRDT to SQLite cache
   */
  async syncSmartFoldersToCache(sdId: string): Promise<void> {
    return this.smartFolderManager.syncSmartFoldersToCache(sdId);
  }

  /**
   * Reload a reference from disk (for cross-instance sync)
   */
  async reloadReference(referenceId: string, sdId: string): Promise<void> {
    return this.referenceManager.reloadReference(sdId, referenceId);
  }

  /**
   * Load a ReferenceDoc into memory and return it.
   */
  async loadReferenceDoc(
    sdId: string,
    referenceId: string
  ): Promise<import('@notecove/shared').ReferenceDoc> {
    return this.referenceManager.loadReference(sdId, referenceId);
  }

  /**
   * Get a loaded ReferenceDoc (if in memory).
   */
  getReferenceDoc(referenceId: string): import('@notecove/shared').ReferenceDoc | undefined {
    return this.referenceManager.getReferenceDoc(referenceId);
  }

  /**
   * Set deletion logger callback for cross-instance purge discovery.
   * Must be called after CRDTManager is created and sdWatcherManager is available.
   */
  setDeletionLoggerCallback(
    callback: (sdId: string) => import('@notecove/shared').DeletionLogger | undefined
  ): void {
    this.projectsManager.setDeletionLoggerCallback(callback);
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
      mainLogger.error(
        `[CRDT Manager] Failed to query database for task ${id}:`,
        error instanceof Error ? error : new Error(String(error))
      );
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
        mainLogger.error(
          `[CRDT Manager] Failed to query database for note ${noteId}:`,
          error instanceof Error ? error : new Error(String(error))
        );
      }

      // Fallback to active/primary SD
      try {
        const activeSD = await this.database.getActiveStorageDir();
        if (activeSD) {
          mainLogger.debug(
            `[CRDT Manager] No sdId found for note ${noteId}, using active SD: ${activeSD.id}`
          );
          return activeSD.id;
        }
        const allSDs = await this.database.getAllStorageDirs();
        if (allSDs.length > 0 && allSDs[0]) {
          mainLogger.debug(
            `[CRDT Manager] No sdId found for note ${noteId}, using first SD: ${allSDs[0].id}`
          );
          return allSDs[0].id;
        }
      } catch (error) {
        mainLogger.error(
          `[CRDT Manager] Failed to query SDs for fallback:`,
          error instanceof Error ? error : new Error(String(error))
        );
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
        debugLog(`[CRDT Manager] loadNoteWithRetry attempt ${attempt} for ${itemType} ${noteId}`);
        // Route to appropriate storage based on item type
        const loadResult = itemIsTask
          ? await this.storageManager.loadTask(sdId, noteId)
          : await this.storageManager.loadNote(sdId, noteId);

        debugLog(
          `[CRDT Manager] Loaded ${itemType} ${noteId} from storage, vectorClock: ${JSON.stringify(loadResult.vectorClock)}`
        );
        mainLogger.debug(
          `[CRDT Manager] Loaded ${itemType} ${noteId} from storage, vectorClock: ${JSON.stringify(loadResult.vectorClock)}`
        );

        // Create snapshot from loaded state
        // CRITICAL: Pass noteId as GUID to ensure consistent client IDs between main and renderer
        const snapshot = DocumentSnapshot.fromStorage(
          Y.encodeStateAsUpdate(loadResult.doc),
          loadResult.vectorClock,
          noteId
        );
        debugLog(`[CRDT Manager] Created snapshot for ${itemType} ${noteId}`);
        loadResult.doc.destroy(); // Clean up the temporary doc
        debugLog(`[CRDT Manager] Returning snapshot for ${itemType} ${noteId}`);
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
          mainLogger.warn(
            `[CRDT Manager] Transient error loading ${itemType} ${noteId} (attempt ${attempt + 1}/${delays.length + 1}), retrying in ${delay}ms: ${errorMessage}`
          );
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }

        // Non-transient error or exhausted retries
        mainLogger.error(
          `Failed to load ${itemType} ${noteId}:`,
          error instanceof Error ? error : new Error(String(error))
        );
        break;
      }
    }

    // All retries failed — throw so callers get an explicit error rather than
    // silently loading empty content (which would corrupt the user's data if saved)
    throw new Error(
      `Failed to load ${itemType} ${noteId} from storage after ${delays.length + 1} attempts`
    );
  }

  // MARK: - Snapshot Operations (delegated to SnapshotManager)

  /**
   * Flush all pending updates to disk and wait for all operation queues
   * Should be called before destroy() during graceful shutdown
   */
  async flush(): Promise<void> {
    return this.snapshotManager.flush(this.pendingUpdates);
  }

  /**
   * Get count of notes that have unsaved edits needing snapshots
   */
  getPendingSnapshotCount(): number {
    return this.snapshotManager.getPendingSnapshotCount();
  }

  /**
   * Create snapshots for all loaded documents with unsaved edits
   * Called during graceful shutdown to ensure all edits are persisted
   */
  async flushSnapshots(onProgress?: (current: number, total: number) => void): Promise<void> {
    return this.snapshotManager.flushSnapshots(onProgress);
  }

  /**
   * Clean up all documents
   */
  destroy(): void {
    // Destroy snapshot manager (stops periodic checker)
    this.snapshotManager.destroy();

    for (const state of this.documents.values()) {
      state.snapshot.destroy();
    }
    this.documents.clear();

    for (const timer of this.channelUnloadTimers.values()) {
      clearTimeout(timer);
    }
    this.channelUnloadTimers.clear();

    for (const state of this.channelDocs.values()) {
      state.doc.destroy();
    }
    this.channelDocs.clear();

    // Destroy delegated managers
    this.folderTreeManager.destroy();
    this.projectsManager.destroy();
    this.smartFolderManager.destroy();
    this.referenceManager.destroy();
  }
}
